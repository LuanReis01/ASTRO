import type { Pool } from "pg";
import type { Send } from "./connection.ts";
import { command, readHome, type Known } from "./home.ts";
import type { Home } from "./tools.ts";

/**
 * O que se diz à Alexa para ela procurar aparelhos novos nas contas que tem ligadas, como a do Smart Life.
 * É uma frase fixa: não é uma ordem livre, por isso não pede autorização.
 */
const DISCOVER = "descobrir dispositivos";
/** Quem acaba de emparelhar um aparelho ainda lhe está a dar o nome. */
const SETTLE_MS = 60_000;

/** searching: procura, e não diz o que encontrou. missing: não está ligada. failed: não recebeu o pedido. */
export type AlexaSearch = "searching" | "missing" | "failed";
export interface Welcome { readonly devices: readonly Known[]; readonly alexa?: AlexaSearch }

const accountOf = (key: string) => key.split(":")[0]!;

export class Newcomers {
  readonly #pool: Pool;
  readonly #home: Home;
  readonly #resync: () => Promise<unknown>;
  readonly #allowed: () => boolean;
  /** Quando se viu cada aparelho pela primeira vez. */
  readonly #since = new Map<string, number>();

  /** `resync` volta a ler o Smart Life, e `allowed` diz se a política deixa falar com a Alexa. */
  constructor(pool: Pool, home: Home, resync: () => Promise<unknown>, allowed: () => boolean) {
    this.#pool = pool;
    this.#home = home;
    this.#resync = resync;
    this.#allowed = allowed;
  }

  /** Os que ainda não se conhecem. Uma conta acabada de ligar não traz novidades: o que ela já tinha fica conhecido. */
  async #unknown(send: Send): Promise<Known[]> {
    const { known: present } = await readHome(send);
    const keys = present.map(({ key }) => key);
    // Um aparelho retirado volta a ser novo se for ligado outra vez.
    await this.#pool.query("delete from memory.home_devices where key <> all($1::text[])", [keys]);
    const { rows } = await this.#pool.query<{ key: string }>("select key from memory.home_devices");
    const known = new Set(rows.map(({ key }) => key));
    const accounts = new Set([...known].map(accountOf));
    await this.#claim(keys.filter((key) => !accounts.has(accountOf(key))));
    return present.filter(({ key }) => !known.has(key) && accounts.has(accountOf(key)));
  }

  /** Fica com os que mais ninguém anunciou. */
  async #claim(keys: readonly string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const { rows } = await this.#pool.query<{ key: string }>(
      "insert into memory.home_devices (key) select unnest($1::text[]) on conflict do nothing returning key", [keys]);
    return new Set(rows.map(({ key }) => key));
  }

  async #search(send: Send): Promise<AlexaSearch> {
    const { echoes } = await readHome(send);
    if (echoes.length === 0) return "missing";
    const echo = echoes.find(({ available }) => available);
    if (!echo || !this.#allowed()) return "failed";
    return command(send, echo.name, DISCOVER).then(() => "searching" as const, () => "failed" as const);
  }

  /** Dá os novos como conhecidos e manda a Alexa procurá-los. Com `always`, manda mesmo sem haver novos. */
  welcome(always = false): Promise<Welcome | undefined> {
    return this.#home(async (send) => {
      // Sem a base de dados não se sabe quais são novos, mas a Alexa pode procurar na mesma.
      const devices = await this.#unknown(send).then(async (found) => {
        const mine = await this.#claim(found.map(({ key }) => key));
        return found.filter(({ key }) => mine.has(key));
      }).catch((error: unknown) => { if (always) return []; throw error; });
      if (!devices.length && !always) return undefined;
      // Uma Alexa nova não se procura a si própria.
      const search = always || devices.some(({ key }) => accountOf(key) === "tuya");
      return { devices, ...(search ? { alexa: await this.#search(send) } : {}) };
    });
  }

  /** Corre de poucos em poucos segundos e só lê a VM. Devolve o que há para contar à pessoa. */
  async watch(now = Date.now()): Promise<Welcome | undefined> {
    const waiting = new Set((await this.#home((send) => this.#unknown(send))).map(({ key }) => key));
    for (const key of this.#since.keys()) if (!waiting.has(key)) this.#since.delete(key);
    for (const key of waiting) if (!this.#since.has(key)) this.#since.set(key, now);
    if (![...this.#since.values()].some((since) => now - since >= SETTLE_MS)) return undefined;
    // O Home Assistant não acompanha a mudança de nome no Smart Life. Se isto falhar, conta-se com o nome que há.
    await this.#resync().catch(() => undefined);
    return this.welcome();
  }
}

const list = new Intl.ListFormat("pt-BR");

/** Como se conta à pessoa. */
export function newsOf({ devices, alexa }: Welcome): string {
  const names = (controllable: boolean) => devices.filter((one) => one.controllable === controllable).map(({ name }) => name);
  const [ready, others] = [names(true), names(false)];
  return [
    ...(ready.length ? [`Encontrei ${list.format(ready)} e já dá para usar comigo.`] : []),
    ...(others.length ? [`Encontrei ${list.format(others)}, mas ainda não sei controlar.`] : []),
    ...(alexa === undefined ? [] : [alexa === "searching" ? "Pedi à Alexa para procurar também."
      : alexa === "missing" ? "A Alexa ainda não está ligada a mim. Se quiser, diga: liga a Alexa."
        : "A Alexa não recebeu o meu pedido para procurar também. Mais tarde, diga: sincroniza os aparelhos."]),
  ].join(" ");
}
