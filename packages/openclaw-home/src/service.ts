import { readFileSync, rmSync } from "node:fs";
import { createServer, request, type IncomingMessage, type Server } from "node:http";
import { ACCOUNTS, type Account, type Accounts, type Health } from "./accounts.ts";
import { Linker, type LinkView } from "./link.ts";

export interface Synced { readonly accounts: Readonly<Record<Account, Health>>; readonly fresh: readonly string[] }

const MAX_BYTES = 10_000;

async function read(message: IncomingMessage, limit = Infinity): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of message as AsyncIterable<Buffer>) {
    if ((size += part.length) > limit) throw new Error("Pedido demasiado grande.");
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}

/**
 * O serviço das contas. É o único que está sempre a correr com o acesso de administração do Home Assistant,
 * e só sabe fazer isto: sincronizar e ligar uma conta. O Gateway fala com ele por um socket local.
 */
export function createAccountsServer(accounts: Accounts, linker = new Linker(accounts)): Server {
  const syncing = new Map<Account | undefined, Promise<Synced>>();
  return createServer(async (req, res) => {
    const reply = (status: number, answer: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer ?? null));
    try {
      const body = req.method === "POST" ? JSON.parse(await read(req, MAX_BYTES) || "{}") as Record<string, unknown> : {};
      switch (`${req.method} ${req.url}`) {
        case "POST /sync": {
          const only = ACCOUNTS.find((account) => account === body["only"]);
          if (!syncing.has(only)) syncing.set(only, accounts.sync(only).finally(() => syncing.delete(only)));
          return reply(200, await syncing.get(only));
        }
        case "GET /linked": return reply(200, await accounts.linked());
        case "GET /link": return reply(200, linker.view);
        case "POST /link/start":
          return ACCOUNTS.includes(body["account"] as Account) ? reply(200, linker.start(body["account"] as Account)) : reply(400, "Conta desconhecida.");
        case "POST /link/answer": return reply(200, linker.answer(body));
        case "POST /link/stop": linker.stop(); return reply(200, null);
        default: return reply(404, "Pedido desconhecido.");
      }
    } catch (error) {
      // O registo não leva o que a pessoa escreveu.
      const message = error instanceof SyntaxError ? "pedido ilegível" : (error as Error).message;
      console.error(`${req.url}: ${message}`);
      reply(500, message);
    }
  });
}

/** O código do Smart Life que o Home Assistant já guarda. O systemd deixa aqui só o código, quando arranca o serviço. */
function savedCode(): string | undefined {
  const file = process.env["ASTRO_HOME_CODE_FILE"];
  try {
    return file ? readFileSync(file, "utf8").trim() || undefined : undefined;
  } catch {
    return undefined;
  }
}

export function serve(accounts: Accounts): void {
  const server = createAccountsServer(accounts, new Linker(accounts, undefined, undefined, savedCode));
  // Na VM, o systemd cria o socket e entrega-o já aberto.
  if (process.env["LISTEN_PID"] === String(process.pid)) server.listen({ fd: 3 });
  else {
    const path = process.env["ASTRO_HOME_SOCKET"];
    if (!path) throw new Error("Falta a variável ASTRO_HOME_SOCKET.");
    rmSync(path, { force: true });
    server.listen(path);
  }
  process.once("SIGTERM", () => { server.close(); server.closeAllConnections(); });
}

/** O lado do Gateway. */
export class AccountsClient {
  readonly #socket: string;
  constructor(socket: string) { this.#socket = socket; }

  #ask<T>(method: string, path: string, body?: object, ms = 10_000): Promise<T> {
    return new Promise((ok, fail) => {
      const req = request({ socketPath: this.#socket, path, method, signal: AbortSignal.timeout(ms) }, (res) => {
        read(res).then((text) => {
          const answer = JSON.parse(text) as unknown;
          if (res.statusCode === 200) ok(answer as T);
          else fail(new Error(String(answer)));
        }).catch(fail);
      });
      req.on("error", () => fail(new Error("O serviço que liga as contas da casa não responde.")));
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }

  sync = (only?: Account) => this.#ask<Synced>("POST", "/sync", { only }, 120_000);
  linked = () => this.#ask<Readonly<Record<Account, boolean>>>("GET", "/linked");
  view = () => this.#ask<LinkView | null>("GET", "/link");
  start = (account: Account) => this.#ask<LinkView>("POST", "/link/start", { account });
  answer = (input: object) => this.#ask<LinkView | null>("POST", "/link/answer", input);
  stop = () => this.#ask<null>("POST", "/link/stop", {});
}
