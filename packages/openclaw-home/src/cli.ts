import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { HOME_URL, withHome, type Send } from "./connection.ts";
import { readHome } from "./home.ts";

const URL_BASE = process.env["ASTRO_HOME_URL"] ?? HOME_URL;
const CLIENT = `${URL_BASE}/`;
const TEN_YEARS = 3650;

/** As integrações do Home Assistant, pelo nome que o comando lhes dá. */
const DOMAINS: Readonly<Record<string, string>> = { luz: "tuya", alexa: "alexa_devices" };

/** O que é para a pessoa vai para a saída de erros. A saída normal é só para o instalador. */
const say = (text: string) => process.stderr.write(`${text}\n`);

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
}

async function http<T>(method: string, path: string, options: { token?: string; json?: unknown; form?: Record<string, string> } = {}): Promise<T> {
  const answer = await fetch(`${URL_BASE}${path}`, {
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

// --- Primeira vez -------------------------------------------------------------

const tokenFrom = async (code: string) =>
  (await http<{ access_token: string }>("POST", "/auth/token", { form: { grant_type: "authorization_code", code, client_id: CLIENT } })).access_token;

const lasting = (token: string, name: string) =>
  withHome(URL_BASE, token, (send) => send<string>({ type: "auth/long_lived_access_token", client_name: name, lifespan: TEN_YEARS }));

/** Cria os dois acessos: um que liga contas, só para o root, e outro que só usa os aparelhos, para o ASTRO. */
async function prepare(): Promise<void> {
  const password = () => randomBytes(24).toString("base64url");
  const { auth_code: code } = await http<{ auth_code: string }>("POST", "/api/onboarding/users", {
    json: { name: "Administração", username: "administracao", password: password(), client_id: CLIENT, language: "pt-BR" },
  });
  const session = await tokenFrom(code);
  const admin = await lasting(session, "Comando astro");

  const login = { username: "astro", password: password() };
  await withHome(URL_BASE, session, async (send) => {
    const { user } = await send<{ user: { id: string } }>({ type: "config/auth/create", name: "ASTRO", group_ids: ["system-users"] });
    await send({ type: "config/auth_provider/homeassistant/create", user_id: user.id, ...login });
  });
  const { flow_id: flow } = await http<{ flow_id: string }>("POST", "/auth/login_flow", {
    json: { client_id: CLIENT, handler: ["homeassistant", null], redirect_uri: CLIENT },
  });
  const { result } = await http<{ result: string }>("POST", `/auth/login_flow/${flow}`, { json: { client_id: CLIENT, ...login } });
  const user = await lasting(await tokenFrom(result), "Gateway");
  process.stdout.write(`ASTRO_HOME_ADMIN=${admin}\nASTRO_HOME_TOKEN=${user}\n`);
}

// --- Ligar contas -------------------------------------------------------------

/** Lê respostas da pessoa. As linhas podem chegar todas de uma vez, por isso há um só leitor. */
function asker() {
  let hidden = false;
  const output = new Writable({ write(chunk, _encoding, done) { if (!hidden) process.stderr.write(chunk); done(); } });
  const terminal = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY === true });
  const lines = terminal[Symbol.asyncIterator]();
  return {
    async ask(question: string, secret = false): Promise<string> {
      process.stderr.write(secret ? `${question} (não aparece no ecrã): ` : `${question}: `);
      hidden = secret;
      const { value, done } = await lines.next();
      hidden = false;
      if (secret) process.stderr.write("\n");
      if (done) throw new Error("Cancelado. Nada foi ligado.");
      return String(value).trim();
    },
    close: () => terminal.close(),
  };
}

const entries = async (admin: string, name: string) =>
  (await http<Entry[]>("GET", "/api/config/config_entries/entry", { token: admin })).filter(({ domain }) => domain === DOMAINS[name]);
const remove = (admin: string, entry: Entry) => http("DELETE", `/api/config/config_entries/entry/${entry.entry_id}`, { token: admin });
const flows = "/api/config/config_entries/flow";
const begin = (admin: string, name: string) => http<Flow>("POST", flows, { token: admin, json: { handler: DOMAINS[name] } });
const answer = (admin: string, flow: Flow, json: object) => http<Flow>("POST", `${flows}/${flow.flow_id}`, { token: admin, json });

const reason = (flow: Flow) => {
  const { msg, code } = flow.description_placeholders ?? {};
  return msg ? ` O serviço disse: ${String(msg)} (${String(code)}).` : "";
};

function showQr(data: string): void {
  const { stdout, status } = spawnSync("qrencode", ["-t", "ANSIUTF8", "-l", "Q", "-m", "2"], { input: data, encoding: "utf8" });
  if (status !== 0) throw new Error("Não foi possível desenhar o código QR.");
  say(stdout);
}

async function linkLight(admin: string): Promise<string> {
  say("No telemóvel, na aplicação Smart Life: separador Eu (Me), roda dentada, Conta e segurança, Código do utilizador (User Code).");
  const person = asker();
  try {
    let flow = await begin(admin, "luz");
    flow = await answer(admin, flow, { user_code: await person.ask("Código do utilizador") });
    if (flow.step_id !== "scan") throw new Error(`O Smart Life não aceitou esse código.${reason(flow)} Nada foi ligado.`);
    say("\nAinda na aplicação Smart Life: no ecrã principal, carrega em + e em Ler (Scan). Aponta para este código e confirma no telemóvel.");
    for (let attempt = 0; attempt < 4; attempt++) {
      const qr = flow.data_schema?.find((field) => field.selector?.qr_code)?.selector?.qr_code?.data;
      if (!qr) throw new Error("O Smart Life não deu um código QR.");
      showQr(qr);
      await person.ask("Depois de confirmares no telemóvel, carrega em Enter");
      flow = await answer(admin, flow, {});
      if (flow.type === "create_entry") return flow.result!.entry_id;
      say(`Ainda não ficou autorizado.${reason(flow)} Lê este código novo:`);
    }
    throw new Error("O Smart Life não confirmou. Nada foi ligado.");
  } finally {
    person.close();
  }
}

async function linkAlexa(admin: string, before: readonly Entry[]): Promise<string> {
  say("A conta Amazon tem de ter a verificação em dois passos por aplicação, e não por SMS. O guia é infra/casa/ligar.md.");
  const person = asker();
  try {
    const username = await person.ask("E-mail da conta Amazon");
    const password = await person.ask("Palavra-passe da Amazon", true);
    const code = (await person.ask("Código de 6 algarismos da aplicação de autenticação")).replace(/\s/g, "");
    if (!username.includes("@") || !password || !/^\d{6}$/.test(code)) throw new Error("Falta o e-mail, a palavra-passe ou os 6 algarismos. Nada foi ligado.");
    // A mesma conta não pode estar ligada duas vezes.
    for (const entry of before) await remove(admin, entry);
    say("A entrar na Amazon. Pode demorar um minuto.");
    let flow = await answer(admin, await begin(admin, "alexa"), { username, password, code });
    for (const end = Date.now() + 120_000; flow.type.startsWith("progress") && Date.now() < end;) {
      await new Promise((ok) => setTimeout(ok, 1000));
      flow = await http<Flow>("GET", `${flows}/${flow.flow_id}`, { token: admin });
    }
    if (flow.type === "create_entry") return flow.result!.entry_id;
    const why = flow.errors?.["base"];
    // Depois de entrar, o Home Assistant acaba o processo sozinho e a resposta pode já não existir.
    throw new Error(why === "invalid_auth" ? "A Amazon não aceitou estes dados. Confirma-os e espera por um código novo."
      : why === "cannot_connect" ? "Não foi possível chegar à Amazon." : `A Amazon não deixou entrar (${why ?? flow.reason ?? flow.type}).`);
  } finally {
    person.close();
  }
}

async function link(admin: string, name: string): Promise<void> {
  const before = await entries(admin, name);
  if (name === "alexa") await linkAlexa(admin, before);
  else {
    const added = await linkLight(admin);
    // Só depois de a nova funcionar. As lâmpadas ficam com a ligação antiga até ela sair.
    for (const entry of before) await remove(admin, entry);
    if (before.length) await http("POST", `/api/config/config_entries/entry/${added}/reload`, { token: admin });
  }
  await check(admin, [name]);
}

// --- Confirmar ----------------------------------------------------------------

async function check(admin: string, names: readonly string[] = Object.keys(DOMAINS)): Promise<void> {
  let bad = false;
  let linked = 0;
  for (const name of names) {
    const label = name === "luz" ? "Smart Life" : "Alexa";
    let [entry] = await entries(admin, name);
    for (const end = Date.now() + 45_000; entry && /progress|retry|not_loaded/.test(entry.state) && Date.now() < end;) {
      await new Promise((ok) => setTimeout(ok, 1000));
      [entry] = await entries(admin, name);
    }
    if (!entry) { say(`${label}: por ligar (sudo astro casa ${name})`); continue; }
    linked++;
    if (entry.state !== "loaded") {
      bad = true;
      say(`${label}: a conta não responde. Se continuar assim, liga outra vez: sudo astro casa ${name}`);
      continue;
    }
    const { lights, echoes } = await withHome(URL_BASE, admin, (send: Send) => readHome(send));
    const found = name === "luz" ? lights : echoes;
    if (found.length === 0) { bad = true; say(`${label}: a conta está ligada, mas não tem ${name === "luz" ? "lâmpadas" : "nenhuma Alexa"}.`); }
    for (const one of found) say(`${label}: ${one.name}${one.available ? "" : " (sem resposta: confirma se tem energia e Internet)"}`);
  }
  if (bad || (linked === 0 && names.length === 1)) throw new Error("A ligação não ficou bem. A razão está acima.");
}

async function main(action: string | undefined, name = ""): Promise<void> {
  if (action === "preparar") return prepare();
  const admin = process.env["ASTRO_HOME_ADMIN"];
  if (!admin) throw new Error("A casa ainda não está instalada.");
  if (action === "ligar" && Object.hasOwn(DOMAINS, name)) return link(admin, name);
  if (action === "testar") return check(admin);
  if (action === "desligar") {
    for (const one of Object.keys(DOMAINS)) for (const entry of await entries(admin, one)) await remove(admin, entry);
    return;
  }
  throw new Error("Uso: preparar | ligar luz|alexa | testar | desligar");
}

main(process.argv[2], process.argv[3]).catch((error: unknown) => { say(`ERRO: ${(error as Error).message}`); process.exitCode = 1; });
