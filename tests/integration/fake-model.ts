import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

interface Message {
  readonly role: string;
  readonly content: unknown;
}
interface Step {
  readonly tool: string;
  readonly args: Record<string, unknown>;
}

const MARK = "PASSOS:";
const plain = (content: unknown): string =>
  typeof content === "string" ? content : (content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");

/** Escreve um pedido que diz ao modelo falso que ferramentas chamar, por ordem. */
export const script = (text: string, ...steps: Step[]) => `${text} ${MARK}${JSON.stringify(steps)}${MARK}`;

/**
 * Servidor com a API da OpenAI que segue o guião da mensagem. Substitui só o modelo:
 * tudo o resto, incluindo as ferramentas e as aprovações, é o OpenClaw real.
 */
export async function startFakeModel() {
  const requests: Message[][] = [];
  let calls = 0;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      const { messages } = JSON.parse(body) as { messages: Message[] };
      requests.push(messages);
      const asked = messages.findLastIndex((m) => m.role === "user" && plain(m.content).includes(MARK));
      const lastUser = messages.findLastIndex((m) => m.role === "assistant" || m.role === "tool");
      const steps: Step[] = asked < 0 ? [] : JSON.parse(plain(messages[asked]!.content).split(MARK)[1]!);
      const done = messages.slice(asked + 1).filter((m) => m.role === "tool").length;
      const answered = asked >= 0 && messages.slice(asked + 1, lastUser + 1)
        .some((m) => m.role === "assistant" && plain(m.content ?? "").includes("feito"));
      const step = answered ? undefined : steps[done];
      const delta = step
        ? { tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
        : { content: "feito" };
      const chunk = (choice: object) =>
        `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, finish_reason: null, delta: {}, ...choice }] })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(chunk({ delta: { role: "assistant", ...delta } })
        + chunk({ finish_reason: step ? "tool_calls" : "stop" }) + "data: [DONE]\n\n");
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    /** Tudo o que o último pedido enviou ao modelo. */
    lastRequest: () => (requests.at(-1) ?? []).map((m) => plain(m.content ?? "")).join("\n"),
    stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }),
  };
}
