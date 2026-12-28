import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const TASK = { id: "trig_01Teste", token: "sk-ant-oat01-falso" };
export const SESSION = "https://claude.ai/code/session_01Teste";

/** A tarefa do Claude na nuvem, com as respostas que a documentação descreve. */
export async function startFakeTask({ port = 0 } = {}) {
  const started: string[] = [];
  let asked = 0;
  let next: { status: number; headers?: Record<string, string> } | "cut" | undefined;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    asked++;
    const reply = (status: number, value: object, headers = {}) => res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value));
    const error = (status: number, headers = {}) => reply(status, { type: "error", error: { type: "erro", message: "erro" } }, headers);
    if (req.method !== "POST" || req.url !== `/v1/claude_code/routines/${TASK.id}/fire`) return error(404);
    if (req.headers.authorization !== `Bearer ${TASK.token}`) return error(401);
    if (!req.headers["anthropic-version"]) return error(400);
    if (next) {
      const now = next;
      next = undefined;
      return now === "cut" ? req.socket.destroy() : error(now.status, now.headers);
    }
    const { text } = JSON.parse(body) as { text: string };
    if (text.length > 65_536) return error(400);
    started.push(text);
    return reply(200, { type: "routine_fire", claude_code_session_id: "session_01Teste", claude_code_session_url: SESSION });
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url, started, asked: () => asked,
    env: { ASTRO_MELHORIAS_FALSO: url, ASTRO_MELHORIAS_TAREFA: TASK.id, ASTRO_MELHORIAS_CODIGO: TASK.token },
    /** A resposta seguinte falha assim. */
    failOnce(how: typeof next) { next = how; },
    stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }),
  };
}

// Na prova do instalador corre à parte: node fake-task.ts PORTA
if (import.meta.main) await startFakeTask({ port: Number(process.argv[2]) });
