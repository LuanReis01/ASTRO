import type { Pool } from "pg";
import webpush from "web-push";

/** O que aparece no ecrã do dispositivo. Vai cifrado: o serviço de avisos do navegador não o lê. */
export interface Alert {
  readonly title: string;
  readonly text: string;
  /** Para uma página que esteja a ouvir o poder dizer em voz alta. */
  readonly spoken: string;
  /** Chega à página por dois caminhos: com isto, só o diz uma vez. */
  readonly id?: string | undefined;
  /** A conversa a abrir com um toque. */
  readonly sessionKey?: string | undefined;
}

export interface Subscription {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

type Send = (to: Subscription, payload: string, keys: { publicKey: string; privateKey: string }) => Promise<unknown>;

/**
 * Serviços de avisos dos navegadores: Chrome, Brave e Edge no Android, Safari, Firefox e Edge.
 * O endereço vem da página, e sem esta lista podia pôr a VM a falar com qualquer sítio.
 */
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const TTL_SECONDS = 24 * 60 * 60;
/** O limite dos serviços ronda os 4 KB, já cifrado. */
const MAX_TEXT = 500;

const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

export function readSubscription(input: unknown): Subscription | undefined {
  const { endpoint, keys } = (input ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (!isText(endpoint, 1000) || !URL.canParse(endpoint) || !isText(keys?.p256dh, 200) || !isText(keys?.auth, 100)) return undefined;
  const { protocol, hostname, port } = new URL(endpoint);
  if (protocol !== "https:" || port !== "" || !SERVICES.some((service) => service.test(hostname))) return undefined;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** `contact` identifica quem envia, como os serviços exigem: a morada da própria página. */
export const createSend = (contact: string): Send => (to, payload, keys) =>
  webpush.sendNotification(to, payload, { vapidDetails: { subject: contact, ...keys }, TTL: TTL_SECONDS, urgency: "high", timeout: 10_000 });

const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);

interface Device { readonly device_id: string; readonly endpoint: string; readonly p256dh: string; readonly auth: string }

export class Alerts {
  readonly #pool: Pool;
  readonly #send: Send;
  /** Os dispositivos ainda aprovados. Retirar um na VM também lhe corta os avisos. */
  readonly #approved: () => Promise<ReadonlySet<string>>;
  /** Os últimos dispositivos e chaves lidos, para poder avisar de que a base de dados caiu. */
  #last: { readonly rows: readonly Device[]; readonly keys: { publicKey: string; privateKey: string } } | undefined;
  readonly #warn: (message: string) => void;

  constructor(pool: Pool, options: { send: Send; approved: () => Promise<ReadonlySet<string>>; warn: (message: string) => void }) {
    this.#pool = pool;
    this.#send = options.send;
    this.#approved = options.approved;
    this.#warn = options.warn;
  }

  async #keys(): Promise<{ publicKey: string; privateKey: string }> {
    const read = async () => (await this.#pool.query<{ publicKey: string; privateKey: string }>(
      `select public_key as "publicKey", private_key as "privateKey" from memory.push_key`)).rows[0];
    const existing = await read();
    if (existing) return existing;
    const { publicKey, privateKey } = webpush.generateVAPIDKeys();
    await this.#pool.query(
      "insert into memory.push_key (public_key, private_key) values ($1, $2) on conflict do nothing", [publicKey, privateKey]);
    return (await read())!;
  }

  async publicKey(): Promise<string> { return (await this.#keys()).publicKey; }

  async subscribe(deviceId: string, { endpoint, keys }: Subscription): Promise<void> {
    await this.#pool.query(
      `insert into memory.push_devices (device_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
       on conflict (device_id) do update set endpoint = $2, p256dh = $3, auth = $4`, [deviceId, endpoint, keys.p256dh, keys.auth]);
  }

  async unsubscribe(deviceId: string): Promise<void> {
    await this.#pool.query("delete from memory.push_devices where device_id = $1", [deviceId]);
  }

  /** Lê os dispositivos e as chaves, e fica com eles para quando a base de dados não responder. */
  async remember(): Promise<{ readonly rows: readonly Device[]; readonly keys: { publicKey: string; privateKey: string } }> {
    const { rows } = await this.#pool.query<Device>("select * from memory.push_devices");
    return this.#last = { rows, keys: await this.#keys() };
  }

  /** Avisa todos os dispositivos, ou só um. Devolve quantos receberam. Uma falha não impede os outros. */
  async send(alert: Alert, only?: string): Promise<number> {
    const known = await this.remember().catch((error: unknown) => {
      if (!this.#last) throw error;
      return this.#last;
    });
    const rows = known.rows.filter(({ device_id }) => only === undefined || device_id === only);
    if (rows.length === 0) return 0;
    const { keys } = known;
    const approved = await this.#approved();
    const payload = JSON.stringify({ ...alert, text: cut(alert.text), spoken: cut(alert.spoken) });
    const sent = await Promise.all(rows.map(async ({ device_id, endpoint, p256dh, auth }) => {
      if (!approved.has(device_id)) return this.unsubscribe(device_id).then(() => false, () => false);
      try {
        await this.#send({ endpoint, keys: { p256dh, auth } }, payload, keys);
        return true;
      } catch (error) {
        const status = (error as { statusCode?: unknown }).statusCode;
        // O navegador deitou fora esta inscrição: não volta a funcionar.
        if (status === 404 || status === 410) await this.unsubscribe(device_id).catch(() => undefined);
        else this.#warn(`um dispositivo não recebeu o aviso: ${status ? `HTTP ${String(status)}` : String(error)}`);
        return false;
      }
    }));
    return sent.filter(Boolean).length;
  }
}
