import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { Accounts, http, LABELS, type Account } from "./accounts.ts";
import { HOME_URL, withHome } from "./connection.ts";
import { serve } from "./service.ts";

const URL_BASE = process.env["ASTRO_HOME_URL"] ?? HOME_URL;
const CLIENT = `${URL_BASE}/`;
const TEN_YEARS = 3650;

/** As contas, pelo nome que o comando "astro" lhes dá. */
const NAMES: Readonly<Record<string, Account>> = { luz: "smartlife", alexa: "alexa" };

/** O que é para a pessoa vai para a saída de erros. A saída normal é só para o instalador. */
const say = (text: string) => process.stderr.write(`${text}\n`);

// --- Primeira vez -------------------------------------------------------------

const tokenFrom = async (code: string) =>
  (await http<{ access_token: string }>(URL_BASE, "POST", "/auth/token", { form: { grant_type: "authorization_code", code, client_id: CLIENT } })).access_token;

const lasting = (token: string, name: string) =>
  withHome(URL_BASE, token, (send) => send<string>({ type: "auth/long_lived_access_token", client_name: name, lifespan: TEN_YEARS }));

/** Cria os dois acessos: um que liga contas, só para o root, e outro que só usa os aparelhos, para o ASTRO. */
async function prepare(): Promise<void> {
  const password = () => randomBytes(24).toString("base64url");
  const { auth_code: code } = await http<{ auth_code: string }>(URL_BASE, "POST", "/api/onboarding/users", {
    json: { name: "Administração", username: "administracao", password: password(), client_id: CLIENT, language: "pt-BR" },
  });
  const session = await tokenFrom(code);
  const admin = await lasting(session, "Comando astro");

  const login = { username: "astro", password: password() };
  await withHome(URL_BASE, session, async (send) => {
    const { user } = await send<{ user: { id: string } }>({ type: "config/auth/create", name: "ASTRO", group_ids: ["system-users"] });
    await send({ type: "config/auth_provider/homeassistant/create", user_id: user.id, ...login });
  });
  const { flow_id: flow } = await http<{ flow_id: string }>(URL_BASE, "POST", "/auth/login_flow", {
    json: { client_id: CLIENT, handler: ["homeassistant", null], redirect_uri: CLIENT },
  });
  const { result } = await http<{ result: string }>(URL_BASE, "POST", `/auth/login_flow/${flow}`, { json: { client_id: CLIENT, ...login } });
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

function showQr(data: string): void {
  const { stdout, status } = spawnSync("qrencode", ["-t", "ANSIUTF8", "-l", "Q", "-m", "2"], { input: data, encoding: "utf8" });
  if (status !== 0) throw new Error("Não foi possível desenhar o código QR.");
  say(stdout);
}

async function linkLight(accounts: Accounts): Promise<void> {
  say("No telemóvel, na aplicação Smart Life: separador Eu (Me), roda dentada, Conta e segurança, Código do utilizador (User Code).");
  const person = asker();
  try {
    let scan = await accounts.scan(await person.ask("Código do utilizador"));
    say("\nAinda na aplicação Smart Life: no ecrã principal, carrega em + e em Ler (Scan). Aponta para este código e confirma no telemóvel.");
    for (let attempt = 0; attempt < 4; attempt++) {
      showQr(scan.qr);
      await person.ask("Depois de confirmares no telemóvel, carrega em Enter");
      const again = await accounts.scanned(scan.flow);
      if (!again) return;
      say(`${again.problem} Lê este código novo:`);
      scan = again;
    }
    throw new Error("O Smart Life não confirmou. Nada foi ligado.");
  } finally {
    person.close();
  }
}

async function linkAlexa(accounts: Accounts): Promise<void> {
  say("A conta Amazon tem de ter a verificação em dois passos por aplicação, e não por SMS. O guia é infra/casa/ligar.md.");
  const person = asker();
  try {
    const username = await person.ask("E-mail da conta Amazon");
    const password = await person.ask("Palavra-passe da Amazon", true);
    const code = await person.ask("Código de 6 algarismos da aplicação de autenticação");
    say("A entrar na Amazon. Pode demorar um minuto.");
    await accounts.login({ username, password, code });
  } finally {
    person.close();
  }
}

async function check(accounts: Accounts, wanted: readonly string[] = Object.keys(NAMES)): Promise<void> {
  let bad = false;
  let linked = 0;
  for (const name of wanted) {
    const account = NAMES[name]!;
    const label = LABELS[account];
    const health = await accounts.health(account);
    if (health === "missing") { say(`${label}: por ligar (sudo astro casa ${name})`); continue; }
    linked++;
    if (health === "broken") {
      bad = true;
      say(`${label}: a conta não responde. Se continuar assim, liga outra vez: sudo astro casa ${name}`);
      continue;
    }
    const { appliances, echoes } = await accounts.read();
    const found = account === "alexa" ? echoes : appliances;
    if (found.length === 0) { bad = true; say(`${label}: a conta está ligada, mas não tem ${account === "alexa" ? "nenhuma Alexa" : "aparelhos que o ASTRO controle"}.`); }
    for (const one of found) say(`${label}: ${one.name}${one.available ? "" : " (sem resposta: confirma se tem energia e Internet)"}`);
  }
  if (bad || (linked === 0 && wanted.length === 1)) throw new Error("A ligação não ficou bem. A razão está acima.");
}

/** Só o código do Smart Life, tirado do ficheiro de contas do Home Assistant, que tem também senhas e acessos. */
function savedCode(file: string): string {
  const { data } = JSON.parse(readFileSync(file, "utf8")) as { data: { entries: ReadonlyArray<{ domain: string; data: { user_code?: string } }> } };
  return data.entries.findLast(({ domain }) => domain === "tuya")?.data.user_code ?? "";
}

async function main(action: string | undefined, name = ""): Promise<void> {
  if (action === "preparar") return prepare();
  if (action === "codigo") return void process.stdout.write(savedCode(name));
  const admin = process.env["ASTRO_HOME_ADMIN"];
  delete process.env["ASTRO_HOME_ADMIN"];
  if (!admin) throw new Error("A casa ainda não está instalada.");
  const accounts = new Accounts(URL_BASE, admin);
  if (action === "servir") return serve(accounts);
  if (action === "ligar" && Object.hasOwn(NAMES, name)) {
    await (name === "luz" ? linkLight(accounts) : linkAlexa(accounts));
    return check(accounts, [name]);
  }
  if (action === "testar") return check(accounts);
  if (action === "desligar") return accounts.unlinkAll();
  throw new Error("Uso: preparar | servir | codigo FICHEIRO | ligar luz|alexa | testar | desligar");
}

main(process.argv[2], process.argv[3]).catch((error: unknown) => { say(`ERRO: ${(error as Error).message}`); process.exitCode = 1; });
