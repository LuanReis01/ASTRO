import type { Pool } from "pg";
import type { Send } from "./connection.ts";
import { command, readHome, type House, type Known } from "./home.ts";
import type { Home } from "./tools.ts";

/**
 * O que se diz à Alexa para ela procurar aparelhos novos nas contas que tem ligadas, como a do Smart Life.
 * É uma frase fixa: não é uma ordem livre, por isso não pede autorização.
 */
const DISCOVER = "descobrir dispositivos";
/** Quem acaba de emparelhar um aparelho ainda lhe está a dar o nome. */
const SETTLE_MS = 60_000;
/** Menos do que isto é só a conta a ser relida. */
const AWAY_MS = 60_000;
/** Um aparelho que voltou há pouco pode ser o que a pessoa diz que acabou de ligar. */
const BACK_MS = 30 * 60_000;
/** Tempo em que, depois de um pedido para procurar, também se avisa de um aparelho conhecido que volta. */
const HOPING_MS = 15 * 60_000;

/** searching: procura, e não diz o que encontrou. missing: não está ligada. failed: não recebeu o pedido. */
export type AlexaSearch = "searching" | "missing" | "failed";
export interface Welcome {
  readonly devices: readonly Known[];
  readonly alexa?: AlexaSearch;
  /** Já se conheciam, estavam sem energia ou sem rede e voltaram a responder. */
  readonly back?: readonly string[];
}

const accountOf = (key: string) => key.split(":")[0]!;

export class Newcomers {
  readonly #pool: Pool;
  readonly #home: Home;
  readonly #resync: () => Promise<unknown>;
  readonly #allowed: () => boolean;
  /** Quando se viu cada aparelho pela primeira vez. */
  readonly #since = new Map<string, number>();
  /** Desde quando cada aparelho não responde, e quando voltaram os que não respondiam. */
  readonly #away = new Map<string, number>();
  readonly #back = new Map<string, number>();
  #hopingUntil = 0;

  /** `resync` volta a ler o Smart Life, e `allowed` diz se a política deixa falar com a Alexa. */
  constructor(pool: Pool, home: Home, resync: () => Promise<unknown>, allowed: () => boolean) {
    this.#pool = pool;
    this.#home = home;
    this.#resync = resync;
    this.#allowed = allowed;
  }

  /** Os que ainda não se conhecem. Uma conta acabada de ligar não traz novidades: o que ela já tinha fica conhecido. */
  async #unknown({ known: present }: House): Promise<Known[]> {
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

  /** Repara em quem deixou de responder e em quem voltou. Devolve os que voltaram agora. */
  #notice({ appliances }: House, now: number): string[] {
    return appliances.flatMap(({ id, name, available }) => {
      if (!available) {
        if (!this.#away.has(id)) this.#away.set(id, now);
        return [];
      }
      const since = this.#away.get(id);
      this.#away.delete(id);
      if (since === undefined || now - since < AWAY_MS) return [];
      this.#back.set(id, now);
      return [name];
    });
  }

  async #search(send: Send, { echoes }: House): Promise<AlexaSearch> {
    if (echoes.length === 0) return "missing";
    const echo = echoes.find(({ available }) => available);
    if (!echo || !this.#allowed()) return "failed";
    return command(send, echo.name, DISCOVER).then(() => "searching" as const, () => "failed" as const);
  }

  /** Dá os novos como conhecidos e manda a Alexa procurá-los. Com `always`, manda mesmo sem haver novos. */
  welcome(always = false, now = Date.now()): Promise<Welcome | undefined> {
    return this.#home(async (send) => {
      const house = await readHome(send);
      this.#notice(house, now);
      // Sem a base de dados não se sabe quais são novos, mas a Alexa pode procurar na mesma.
      const devices = await this.#unknown(house).then(async (found) => {
        const mine = await this.#claim(found.map(({ key }) => key));
        return found.filter(({ key }) => mine.has(key));
      }).catch((error: unknown) => { if (always) return []; throw error; });
      if (!devices.length && !always) return undefined;
      // Uma Alexa nova não se procura a si própria.
      const search = always || devices.some(({ key }) => accountOf(key) === "tuya");
      const back = always ? house.appliances.filter(({ id, available }) => available && now - (this.#back.get(id) ?? -Infinity) < BACK_MS).map(({ name }) => name) : [];
      if (always) this.#hopingUntil = devices.length || back.length ? 0 : now + HOPING_MS;
      return { devices, ...(search ? { alexa: await this.#search(send, house) } : {}), ...(back.length ? { back } : {}) };
    });
  }

  /** Corre de poucos em poucos segundos e só lê a VM. Devolve o que há para contar à pessoa. */
  async watch(now = Date.now()): Promise<Welcome | undefined> {
    const house = await this.#home(readHome);
    const back = this.#notice(house, now);
    const waiting = new Set((await this.#unknown(house)).map(({ key }) => key));
    for (const key of this.#since.keys()) if (!waiting.has(key)) this.#since.delete(key);
    for (const key of waiting) if (!this.#since.has(key)) this.#since.set(key, now);
    if (![...this.#since.values()].some((since) => now - since >= SETTLE_MS)) {
      if (!back.length || now >= this.#hopingUntil) return undefined;
      this.#hopingUntil = 0;
      return { devices: [], back };
    }
    // O Home Assistant não acompanha a mudança de nome no Smart Life. Se isto falhar, conta-se com o nome que há.
    await this.#resync().catch(() => undefined);
    return this.welcome();
  }
}

const list = new Intl.ListFormat("pt-BR");

/** Como se conta à pessoa. */
export function newsOf({ devices, alexa, back = [] }: Welcome): string {
  const names = (controllable: boolean) => devices.filter((one) => !one.camera && one.controllable === controllable).map(({ name }) => name);
  const [ready, others] = [names(true), names(false)];
  const cameras = devices.filter((one) => one.camera).map(({ name }) => name);
  return [
    ...(ready.length ? [`Encontrei ${list.format(ready)} e já dá para usar comigo.`] : []),
    ...(cameras.length ? [`Encontrei ${list.format(cameras)}. A imagem se vê na página, em Dispositivos.`] : []),
    ...(back.length ? [`${list.format(back)} ${back.length > 1 ? "voltaram" : "voltou"} a responder e já dá para usar comigo.`] : []),
    ...(others.length ? [`Encontrei ${list.format(others)}, mas ainda não sei controlar.`] : []),
    ...(alexa === undefined ? [] : [alexa === "searching" ? "Pedi à Alexa para procurar também."
      : alexa === "missing" ? "A Alexa ainda não está ligada a mim. Se quiser, diga: liga a Alexa."
        : "A Alexa não recebeu o meu pedido para procurar também. Mais tarde, diga: sincroniza os aparelhos."]),
  ].join(" ");
}
