import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import type { Draft } from "../app/drafts.ts";

export const MESSAGE = "astro_message";
const MOST = 50;
const LONGEST = 2000;

/** Só em memória: uma mensagem por enviar interessa durante uns minutos, e o texto também fica na conversa. */
export class Drafts {
  readonly #kept: Array<Draft & { readonly sessionKey: string }> = [];

  add(sessionKey: string, draft: Draft): void {
    this.#kept.push({ ...draft, sessionKey });
    if (this.#kept.length > MOST) this.#kept.shift();
  }
  of(sessionKey: string): Draft[] {
    return this.#kept.filter((one) => one.sessionKey === sessionKey).map(({ sessionKey: _, ...draft }) => draft);
  }
}

/** Só com o indicativo do país: sem ele, a mensagem podia ir parar a um desconhecido. */
export function readPhone(phone: string): string {
  const digits = phone.replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) throw new Error("O número precisa do indicativo do país, como +351 912 345 678. Se não o souber, não ponha phone: a pessoa escolhe o contato no WhatsApp.");
  return digits;
}

interface Session {
  readonly sessionKey: string;
  readonly runId?: string | undefined;
  readonly assertCurrent: () => void;
}

export function createMessageTool(drafts: Drafts, { sessionKey, runId, assertCurrent }: Session) {
  return {
    name: MESSAGE, label: "Preparar uma mensagem", catalogMode: "direct-only" as const,
    description: "Deixa uma mensagem de WhatsApp pronta na página. Não envia: a pessoa toca para abrir o WhatsApp, confere e envia ela mesma.",
    parameters: {
      type: "object", additionalProperties: false, required: ["text"],
      properties: {
        text: { type: "string", maxLength: LONGEST, description: "A mensagem completa, como a pessoa a escreveria" },
        name: { type: "string", maxLength: 100, description: "Para quem é" },
        phone: { type: "string", maxLength: 30, description: "Só se a pessoa o disse ou está na memória, com o indicativo do país: +351 912 345 678" },
      },
    },
    async execute(id: string, params: unknown) {
      assertCurrent();
      const { text, name, phone } = params as { text?: unknown; name?: unknown; phone?: unknown };
      if (typeof text !== "string" || !text.trim() || text.length > LONGEST) throw new Error(`Falta text, até ${LONGEST} caracteres.`);
      const to = typeof phone === "string" && phone.trim() ? readPhone(phone) : undefined;
      const who = typeof name === "string" && name.trim() ? name.trim().slice(0, 100) : undefined;
      drafts.add(sessionKey, { id, text: text.trim(), ...(who && { name: who }), ...(to && { phone: to }), ...(runId && { runId }), at: Date.now() });
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ ready: true, sent: false, next: to ? "Está na página, por enviar. Falta a pessoa abrir o WhatsApp e enviar." : "Está na página, por enviar. Falta a pessoa abrir o WhatsApp, escolher o contato e enviar." }) }],
        details: {},
      };
    },
  };
}

/** O OpenClaw pode carregar o plugin mais do que uma vez no mesmo processo. */
const KEY = Symbol.for("astro.web.drafts");
const shared = globalThis as { [KEY]?: Drafts };

export function registerMessages(api: OpenClawPluginApi): void {
  const drafts = (shared[KEY] ??= new Drafts());
  api.registerTool({
    contextVersion: 2,
    create({ senderIsOwner, sessionKey, runId, assertInvocationCurrent }) {
      if (senderIsOwner !== true || sessionKey === undefined) return null;
      return createMessageTool(drafts, { sessionKey, runId, assertCurrent: assertInvocationCurrent });
    },
  }, { names: [MESSAGE] });
  api.registerGatewayMethod("astro.messages.list", ({ params: { sessionKey }, respond }) =>
    typeof sessionKey === "string" ? respond(true, { drafts: drafts.of(sessionKey) }) : respond(false, undefined, { code: "INVALID_REQUEST", message: "Pedido inválido." }), { scope: "operator.admin" });
}
