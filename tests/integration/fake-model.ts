import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

interface Message {
  readonly role: string;
  readonly content: unknown;
}
interface Step {
  readonly tool: string;
  readonly args: Record<string, unknown>;
  /** A mesma ferramenta outra vez na mesma resposta, com o mesmo `index`, como a Cloudflare faz. */
  readonly again?: Record<string, unknown>;
}

interface Spoken {
  readonly text: string;
  /** Espera entre pedaços da resposta, para se poder ver ou interromper. */
  readonly pauseMs?: number;
  /** Responde também a pedidos feitos fora de uma conversa. */
  readonly anywhere?: boolean;
  /** Quanto pensa antes da primeira palavra. */
  readonly waitMs?: number;
}

const MARK = "PASSOS:";
/** Um pedido de título cita a mensagem com as aspas protegidas, e esse não é para seguir. */
const SCRIPTED = /PASSOS:\[(\{"|\])/;
const spoken = new Map<string, Spoken>();
const rehearsed = new Map<string, { steps: readonly Step[]; report: string }>();
const plain = (content: unknown): string =>
  typeof content === "string" ? content : (content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");

/** O guião vai na mensagem da pessoa. Assim o que lá manda guardar não conta como palavras dela. */
const hidden = (step: Step) => /astro_memory_(?:save|correct)|astro_agenda_create|astro_tasks/.test(JSON.stringify(step))
  ? JSON.stringify(step).replace(/"(content|title)":"((?:[^"\\]|\\.)*)"/g, (_, name: string, text: string) => `"${name}":"${text.replace(/[a-z0-9]/gi, (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`)
  : JSON.stringify(step);

/** Escreve um pedido que diz ao modelo falso que ferramentas chamar, por ordem. */
export const script = (text: string, ...steps: Step[]) => `${text} ${MARK}[${steps.map(hidden).join()}]${MARK}`;

/** Combina o que faz e o que responde um agente a quem se entrega este pedido. */
export function rehearse(task: string, report: string, ...steps: Step[]): string {
  rehearsed.set(task, { steps, report });
  return task;
}

/** Combina com o modelo falso o que responder a esta mensagem. */
export function answer(text: string, reply: Spoken): string {
  spoken.set(text, reply);
  return text;
}

/**
 * Servidor com a API da OpenAI que segue o guião da mensagem. Substitui só o modelo:
 * tudo o resto, incluindo as ferramentas e as aprovações, é o OpenClaw real.
 */
export async function startFakeModel() {
  const requests: Message[][] = [];
  const seen: Array<{ body: string; tools: string[] }> = [];
  let last: Record<string, unknown> = {};
  let calls = 0;
  let streaming = 0;
  let exhausted = false;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      const { messages, ...options } = JSON.parse(body) as { messages: Message[] };
      last = { ...options, headers: req.headers };
      requests.push(messages);
      seen.push({ body: messages.map((m) => plain(m.content ?? "")).join("\n"), tools: ((options as { tools?: Array<{ function: { name: string } }> }).tools ?? []).map((t) => t.function.name) });
      if (exhausted) {
        // O que a Cloudflare responde quando acabam os pedidos gratuitos do dia.
        res.writeHead(429, { "content-type": "application/json" });
        res.end(JSON.stringify({ errors: [{ code: 3036, message: "You have used up your daily free allocation of 10,000 neurons." }], success: false }));
        return;
      }
      const asked = messages.findLastIndex((m) => m.role === "user" && SCRIPTED.test(plain(m.content)));
      const lastUser = messages.findLastIndex((m) => m.role === "assistant" || m.role === "tool");
      // Um agente recebe o pedido numa conversa nova, sem o guião de quem o chamou.
      const handed = asked < 0 ? messages.findLastIndex((m) => m.role === "user" && [...rehearsed.keys()].some((t) => plain(m.content).includes(t))) : -1;
      if (handed >= 0) {
        const { steps, report } = [...rehearsed].find(([task]) => plain(messages[handed]!.content).includes(task))![1];
        const step = steps[messages.slice(handed + 1).filter((m) => m.role === "tool").length];
        const delta = step
          ? { tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
          : { content: report };
        const piece = (choice: object) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, finish_reason: null, delta: {}, ...choice }] })}\n\n`;
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(piece({ delta: { role: "assistant", ...delta } }) + piece({ finish_reason: step ? "tool_calls" : "stop" }) + "data: [DONE]\n\n");
        return;
      }
      const steps: Step[] = asked < 0 ? [] : JSON.parse(plain(messages[asked]!.content).split(MARK)[1]!);
      const done = messages.slice(asked + 1).filter((m) => m.role === "tool").length;
      const answered = asked >= 0 && messages.slice(asked + 1, lastUser + 1)
        .some((m) => m.role === "assistant" && plain(m.content ?? "").includes("feito"));
      // Sem ferramentas no pedido, só pode responder.
      const step = answered || !("tools" in options) ? undefined : steps[done];
      const delta = step
        ? { tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
        : { content: "feito" };
      const chunk = (choice: object): string =>
        `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, finish_reason: null, delta: {}, ...choice }] })}\n\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      const latest = messages.slice(lastUser + 1).map((m) => plain(m.content ?? "")).join("\n");
      const question = step ? undefined : [...spoken.keys()].find((text) => latest.includes(text));
      if (question) {
        // Fora da conversa, o OpenClaw cita a mensagem para pedir um título.
        const talking = messages.some((m) => plain(m.content ?? "").includes("# Project Context"));
        const { text, pauseMs = 0, waitMs = 0 } = talking || spoken.get(question)!.anywhere ? spoken.get(question)! : { text: question } as Spoken;
        streaming++;
        res.on("close", () => streaming--);
        void (async () => {
          await new Promise((ok) => setTimeout(ok, waitMs));
          for (const piece of text.match(/\S+\s*/g) ?? []) {
            if (res.destroyed) return;
            res.write(chunk({ delta: { role: "assistant", content: piece } }));
            await new Promise((ok) => setTimeout(ok, pauseMs));
          }
          res.end(chunk({ finish_reason: "stop" }) + "data: [DONE]\n\n");
        })();
        return;
      }
      if (step?.again) {
        const pieces = [step.args, step.again].flatMap((args) => [
          { id: `call_${++calls}`, name: step.tool, arguments: "" }, { id: null, name: null, arguments: JSON.stringify(args) },
        ]).map(({ id, ...fn }) => chunk({ delta: { role: "assistant", tool_calls: [{ index: 5, id, type: "function", function: fn }] } }));
        res.end(pieces.join("") + chunk({ finish_reason: "tool_calls" }) + "data: [DONE]\n\n");
        return;
      }
      res.end(chunk({ delta: { role: "assistant", ...delta } })
        + chunk({ finish_reason: step ? "tool_calls" : "stop" }) + "data: [DONE]\n\n");
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    exhaust(value: boolean) { exhausted = value; },
    /** Os parâmetros do último pedido, sem as mensagens. */
    lastOptions: () => last,
    /** O corpo do último pedido, com imagens. */
    lastBody: () => JSON.stringify(requests.at(-1) ?? []),
    /** As ferramentas oferecidas no último pedido. */
    lastTools: () => ((last["tools"] ?? []) as Array<{ function: { name: string } }>).map((t) => t.function.name),
    /** Respostas a meio. */
    streaming: () => streaming,
    /** Os pedidos que contêm este texto, por ordem, com as ferramentas oferecidas. */
    requestsWith: (text: string) => seen.filter(({ body }) => body.includes(text)),
    requestCount: () => requests.length,
    /** Tudo o que o último pedido enviou ao modelo. */
    lastRequest: () => (requests.at(-1) ?? []).map((m) => plain(m.content ?? "")).join("\n"),
    stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }),
  };
}
