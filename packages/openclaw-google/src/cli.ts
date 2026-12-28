import { createHash, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Account, GoogleError, hosts, request, SCOPES, takeCredentials } from "./account.ts";

/** O Google devolve o browser a este endereço. Nada escuta nele: o que interessa é o que fica escrito na barra. */
const RETURN = "http://127.0.0.1:8765/";

const say = (text: string) => process.stderr.write(`${text}\n`);

export function consentUrl(auth: string, clientId: string, state: string, verifier: string): string {
  const url = new URL(auth);
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: RETURN, response_type: "code", scope: SCOPES.join(" "), state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    access_type: "offline", prompt: "consent",
  }).toString();
  return url.href;
}

/** O endereço colado não serve, mas o pedido continua válido: basta colar o certo. */
class WrongAddress extends Error {}

export function codeFrom(pasted: string, state: string): string {
  const url = URL.canParse(pasted.trim()) ? new URL(pasted.trim()) : undefined;
  if (!url || `${url.origin}/` !== RETURN) throw new WrongAddress(`O endereço a colar começa por ${RETURN}`);
  if (url.searchParams.get("error")) throw new Error("O Google não autorizou. Corre o comando outra vez e aceita as permissões.");
  if (url.searchParams.get("state") !== state) throw new WrongAddress("Este endereço é de outra tentativa. Usa o que apareceu agora.");
  const code = url.searchParams.get("code");
  if (!code) throw new WrongAddress("O endereço está incompleto. Copia a barra de endereços toda.");
  return code;
}

/** Pergunta até receber um endereço que sirva. Um engano não pode obrigar a repetir o ID e o segredo. */
async function askCode(state: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  const closed = new AbortController();
  terminal.once("close", () => closed.abort());
  try {
    for (;;) {
      const pasted = await terminal.question("Cola aqui esse endereço: ", { signal: closed.signal });
      try { return codeFrom(pasted, state); } catch (error) {
        if (!(error instanceof WrongAddress) || closed.signal.aborted) throw error;
        say(`${error.message} Tenta outra vez, ou carrega em Ctrl+C para desistir.\n`);
      }
    }
  } catch (error) {
    if ((error as Error).name === "AbortError") throw new Error("Nenhum endereço foi colado.");
    throw error;
  } finally { terminal.close(); }
}

async function check(account: Account): Promise<void> {
  await account.get(`${account.hosts.calendar}/users/me/calendarList`, { maxResults: 1 });
  await account.get(`${account.hosts.mail}/messages`, { maxResults: 1 });
}

/** Escreve as linhas do ficheiro de ambiente na saída, e tudo o resto na saída de erros. */
async function link(): Promise<void> {
  const [clientId, clientSecret] = [process.env["ASTRO_GOOGLE_ID"], process.env["ASTRO_GOOGLE_SECRET"]];
  if (!clientId || !clientSecret) throw new Error("Faltam os dados do cliente OAuth.");
  const [state, verifier] = [randomBytes(16).toString("hex"), randomBytes(48).toString("base64url")];
  const at = hosts();
  say(`\n1. Abre este endereço no computador e entra com a tua conta Google:\n\n${consentUrl(at.auth, clientId, state, verifier)}\n`);
  say("2. Aceita todas as permissões. No fim, o browser diz que não consegue abrir a página. É normal.");
  say(`3. Copia o endereço que ficou na barra do browser, que começa por ${RETURN}\n`);
  const code = await askCode(state);
  const answer = await request(new URL(`${at.token}/token`), {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier,
      grant_type: "authorization_code", redirect_uri: RETURN,
    }),
  });
  if (!answer.ok) throw new Error(/invalid_client/.test(answer.text) ? "O Google não reconhece este ID e segredo de cliente." : "O Google não aceitou o código. Corre o comando outra vez.");
  const { refresh_token: refreshToken, scope = "" } = JSON.parse(answer.text) as { refresh_token?: string; scope?: string };
  const granted = new Set(scope.split(" "));
  if (SCOPES.some((one) => !granted.has(one))) throw new Error("Faltou aceitar alguma permissão. Corre o comando outra vez e marca todas as caixas.");
  if (!refreshToken || !/^[\x21-\x7e]+$/.test(refreshToken)) throw new Error("O Google não deu acesso permanente. Corre o comando outra vez.");
  await check(new Account({ clientId, clientSecret, refreshToken }, at));
  process.stdout.write(`ASTRO_GOOGLE_ID=${clientId}\nASTRO_GOOGLE_SECRET=${clientSecret}\nASTRO_GOOGLE_TOKEN=${refreshToken}\n`);
}

async function main(action: string | undefined): Promise<void> {
  if (action === "ligar") return link();
  const credentials = takeCredentials();
  if (!credentials) throw new Error("A conta Google não está ligada.");
  if (action === "testar") return check(new Account(credentials));
  if (action === "revogar") {
    const answer = await request(new URL(`${hosts().token}/revoke`), { method: "POST", body: new URLSearchParams({ token: credentials.refreshToken }) });
    // 400 quer dizer que já não valia.
    if (!answer.ok && answer.status !== 400) throw new GoogleError("O Google não confirmou.");
    return;
  }
  throw new Error("Uso: ligar | testar | revogar");
}

if (import.meta.main) {
  main(process.argv[2]).catch((error: unknown) => { say(`ERRO: ${(error as Error).message}`); process.exitCode = 1; });
}
