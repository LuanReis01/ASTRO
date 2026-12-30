import { withHome, type Send } from "./connection.ts";
import { readHome, type House } from "./home.ts";

/**
 * As contas que trazem aparelhos, geridas com o acesso de administração do Home Assistant.
 * Só corre no comando "astro" e no serviço das contas. O Gateway nunca tem este acesso.
 */

export type Account = "smartlife" | "alexa";
export const ACCOUNTS: readonly Account[] = ["smartlife", "alexa"];
/** As integrações do Home Assistant. */
const DOMAINS: Readonly<Record<Account, string>> = { smartlife: "tuya", alexa: "alexa_devices" };
export const LABELS: Readonly<Record<Account, string>> = { smartlife: "Smart Life", alexa: "Alexa" };

export type Health = "linked" | "missing" | "broken";

interface Flow {
  readonly type: string;
  readonly flow_id: string;
  readonly step_id?: string;
  readonly errors?: Readonly<Record<string, string>> | null;
  readonly reason?: string;
  readonly description_placeholders?: Readonly<Record<string, unknown>> | null;
  readonly data_schema?: ReadonlyArray<{ readonly selector?: { readonly qr_code?: { readonly data?: string } } }>;
  readonly result?: { readonly entry_id: string };
}

interface Entry {
  readonly entry_id: string;
  readonly domain: string;
  readonly state: string;
  readonly title: string;
}

/** O que se pede à pessoa para ela ler com o Smart Life. */
export interface Scan { readonly flow: string; readonly qr: string }
export interface Login { readonly username: string; readonly password: string; readonly code: string }

/** Um problema que a pessoa pode resolver. */
export class LinkProblem extends Error {}

export async function http<T>(url: string, method: string, path: string, options: { token?: string; json?: unknown; form?: Record<string, string> } = {}): Promise<T> {
  const answer = await fetch(`${url}${path}`, {
    method,
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(options.json !== undefined ? { body: JSON.stringify(options.json) } : options.form ? { body: new URLSearchParams(options.form) } : {}),
    signal: AbortSignal.timeout(90_000),
  }).catch(() => { throw new Error("O Home Assistant não responde."); });
  if (!answer.ok) throw new Error(`O Home Assistant recusou ${path.split("?")[0]} (${answer.status}).`);
  return await answer.json() as T;
}

const FLOWS = "/api/config/config_entries/flow";
const ENTRY = "/api/config/config_entries/entry";
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

const reason = (flow: Flow) => {
  const { msg, code } = flow.description_placeholders ?? {};
  return msg ? ` O serviço disse: ${String(msg)} (${String(code)}).` : "";
};

const refused = (why: string | undefined) => new LinkProblem(
  why === "invalid_auth" ? "A Amazon não aceitou estes dados. Confirme-os e espere por um código novo."
    : why === "cannot_connect" ? "Não foi possível chegar à Amazon."
      : `A Amazon não deixou entrar (${why ?? "sem razão"}).`);

export class Accounts {
  readonly #url: string;
  readonly #admin: string;

  constructor(url: string, admin: string) { this.#url = url; this.#admin = admin; }

  #http<T>(method: string, path: string, json?: unknown): Promise<T> {
    return http<T>(this.#url, method, path, { token: this.#admin, ...(json !== undefined ? { json } : {}) });
  }

  readonly #entries = async (account: Account) =>
    (await this.#http<Entry[]>("GET", ENTRY)).filter(({ domain }) => domain === DOMAINS[account]);
  readonly #remove = ({ entry_id }: Entry) => this.#http("DELETE", `${ENTRY}/${entry_id}`);
  readonly #reload = (id: string) => this.#http("POST", `${ENTRY}/${id}/reload`);
  readonly #begin = (account: Account, extra: object = {}) => this.#http<Flow>("POST", FLOWS, { handler: DOMAINS[account], ...extra });
  readonly #answer = (flow: string, json: object) => this.#http<Flow>("POST", `${FLOWS}/${flow}`, json);

  read(): Promise<House> { return withHome(this.#url, this.#admin, (send: Send) => readHome(send)); }

  /** Que contas estão ligadas e a responder agora, sem esperar por nenhuma. */
  async linked(): Promise<Record<Account, boolean>> {
    const entries = await this.#http<Entry[]>("GET", ENTRY);
    const on = (account: Account) => entries.some(({ domain, state }) => domain === DOMAINS[account] && state === "loaded");
    return { smartlife: on("smartlife"), alexa: on("alexa") };
  }

  /** Espera que a conta acabe de carregar e diz como ficou. */
  async health(account: Account): Promise<Health> {
    for (const end = Date.now() + 45_000; ;) {
      const [entry] = await this.#entries(account);
      if (!entry) return "missing";
      if (entry.state === "loaded") return "linked";
      if (!/progress|retry|not_loaded/.test(entry.state) || Date.now() > end) return "broken";
      await wait(500);
    }
  }

  /** Volta a pedir às contas, ou só a `only`, a lista de aparelhos, e diz os que não havia. */
  async sync(only?: Account): Promise<{ accounts: Record<Account, Health>; fresh: string[] }> {
    const before = new Set(names(await this.read()));
    const accounts = Object.fromEntries(await Promise.all(ACCOUNTS.map(async (account) => {
      // Uma conta que não carregou continua a contar como avariada, sem impedir as outras.
      for (const { entry_id } of only && only !== account ? [] : await this.#entries(account)) await this.#reload(entry_id).catch(() => undefined);
      return [account, await this.health(account)] as const;
    }))) as Record<Account, Health>;
    return { accounts, fresh: names(await this.read()).filter((name) => !before.has(name)) };
  }

  /** Começa a ligação ao Smart Life e devolve o que a pessoa tem de ler com a aplicação. */
  async scan(userCode: string): Promise<Scan> {
    const { flow_id: id } = await this.#begin("smartlife");
    const flow = await this.#answer(id, { user_code: userCode });
    if (flow.step_id !== "scan") {
      await this.cancel(id);
      throw new LinkProblem(`O Smart Life não aceitou esse código.${reason(flow)}`);
    }
    return toScan(flow);
  }

  /** Depois de a pessoa ler o código. Se ainda não ficou autorizado, devolve outro para ler. */
  async scanned(id: string): Promise<(Scan & { problem: string }) | undefined> {
    const before = await this.#entries("smartlife");
    const flow = await this.#answer(id, {});
    if (flow.type !== "create_entry") return { ...toScan(flow), problem: `Ainda não ficou autorizado.${reason(flow)}` };
    // Só depois de a nova funcionar. Os aparelhos ficam com a ligação antiga até ela sair.
    for (const entry of before) await this.#remove(entry);
    if (before.length) await this.#reload(flow.result!.entry_id);
    return undefined;
  }

  async login(login: Login): Promise<void> {
    const { username, password } = login;
    const code = login.code.replace(/\s/g, "");
    if (!username.includes("@") || !password || !/^\d{6}$/.test(code)) throw new LinkProblem("Falta o e-mail, a senha ou os 6 algarismos.");
    const before = await this.#entries("alexa");
    const same = before.find(({ title }) => title.toLowerCase() === username.toLowerCase());
    if (same) {
      // Se falhar, a ligação que havia fica como estava.
      const { flow_id: id } = await this.#begin("alexa", { entry_id: same.entry_id });
      const flow = await this.#answer(id, { password, code });
      if (flow.reason === "reconfigure_successful") return;
      await this.cancel(id);
      throw refused(flow.errors?.["base"] ?? flow.reason);
    }
    const { flow_id: id } = await this.#begin("alexa");
    let flow = await this.#answer(id, { username, password, code });
    for (const end = Date.now() + 120_000; flow.type.startsWith("progress") && Date.now() < end;) {
      await wait(1000);
      flow = await this.#http<Flow>("GET", `${FLOWS}/${id}`);
    }
    if (flow.type !== "create_entry") {
      await this.cancel(id);
      throw refused(flow.errors?.["base"] ?? flow.reason ?? flow.type);
    }
    for (const entry of before) await this.#remove(entry);
  }

  async cancel(flow: string): Promise<void> {
    // O Home Assistant pode já o ter acabado sozinho.
    await this.#http("DELETE", `${FLOWS}/${flow}`).catch(() => undefined);
  }

  async unlinkAll(): Promise<void> {
    for (const account of ACCOUNTS) for (const entry of await this.#entries(account)) await this.#remove(entry);
  }
}

/** Todos os aparelhos que se veem, com ou sem controlo. */
export const names = ({ appliances, echoes, readings, others }: House): string[] =>
  [...appliances, ...echoes, ...readings].map(({ name }) => name).concat(others);

function toScan(flow: Flow): Scan {
  const qr = flow.data_schema?.find((field) => field.selector?.qr_code)?.selector?.qr_code?.data;
  if (!qr) throw new LinkProblem("O Smart Life não deu um código QR.");
  return { flow: flow.flow_id, qr };
}
