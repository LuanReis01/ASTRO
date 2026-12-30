import { mend } from "./mend.ts";
import { failedResult } from "./outcome.ts";
import { Relay, type StreamFn } from "./steady.ts";

type Context = Parameters<StreamFn>[1];
type Tool = NonNullable<Context["tools"]>[number];
type Answer = Awaited<ReturnType<Relay["result"]>>;

export const SUGGEST = "astro_improvements";
/** A pessoa já ouviu a resposta: isto só decide se o pedido dela segue ou não. */
const DECIDE_MS = 6_000;
export const NUDGE_LACK = `[Sistema, não é a pessoa] Você disse que não consegue. Se ela pediu algo que você poderia fazer se tivesse uma função nova, chame agora ${SUGGEST} com action suggest e, em title, o nome curto dessa função, com as palavras dela. `
  + "Se só falta um dado, uma conta por ligar ou uma autorização, se algo deu erro, se é um fato que você não sabe ou se é algo que não deve fazer, não chame nada e responda só: ok.";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const THING = "(?:(?:essa|esta|uma|nenhuma|a|esse|este|um|nenhum|o)s? )?(?:ferramenta|func(?:ao|oes|ionalidade)|capacidade|recurso|acesso|habilidade|permissao para ver)";
/** Não sabe fazer. "Não sei a capital" e "não consegui enviar" são outra coisa. */
const LACK = new RegExp(`\\bnao (?:(?:te|lhe|o|a) )?(?:consigo|tenho (?:como|${THING})|sei fazer|sou capaz|faco iss?o|existe ${THING})\\b|\\b(?:nao|nem) (?:da|dava) para eu\\b|\\bainda nao (?:faco|aprendi|sei como)\\b`);
/** Falta-lhe saber, ouvir ou encontrar alguma coisa, e não uma função. */
const KNOWS = /\bnao (?:(?:te|lhe|o|a) )?(?:consigo|tenho como) (?:(?:te|lhe|me) )?(?:encontr|ach(?:ar|a-)|localiz|ouvi|entend|compreend|confirm|garant|sab|prev|adivinh|lembr|afirm|diz|respond|ter certeza|imagin|parar de|deixar de)/;
/** O que o impede é uma conta, uma autorização ou uma regra. */
const BARRED = /\b(?:pin|autoriz\w*|sem (?:a )?sua (?:permissao|aprovacao)|banc\w*|senhas?|proibid\w*|por seguranca|(?:conta|google|gmail|smart life|alexa|pc|computador)\b[^.!?]{0,30}\b(?:nao (?:esta|foi)|desligad\w*|desconectad\w*|por ligar))\b/;

/** Diz à pessoa que não sabe fazer o que ela pediu. */
export function lacks(text: string): boolean {
  const said = plain(text);
  return said.length < 600 && LACK.test(said) && !KNOWS.test(said) && !BARRED.test(said);
}

const textOf = (answer: Answer) => answer.content.map((part) => part.type === "text" ? part.text : "").join(" ").trim();

/**
 * O dono quer que um pedido que o ASTRO ainda não sabe cumprir siga sozinho para quem constrói a função. O modelo
 * gratuito responde "não consigo" e para aí. A frase ouve-se logo. No fim dela pergunta-se-lhe se falta uma função, e
 * a chamada que ele fizer junta-se à mesma resposta.
 */
export function pursue(answering: StreamFn, asking: StreamFn, noted: (sent: boolean) => void, waitMs = DECIDE_MS) {
  return (model: Parameters<StreamFn>[0], context: Context, options: Parameters<StreamFn>[2], tool: Tool | undefined): Relay => {
    const out = new Relay();
    const turn = context.messages.slice(context.messages.findLastIndex(({ role }) => role === "user"));
    // Uma ferramenta que falhou, ou um pedido já registado, explicam o "não consigo".
    const able = tool !== undefined && !turn.some((message) => failedResult(message as Parameters<typeof failedResult>[0])
      || message.role === "assistant" && message.content.some((part) => part.type === "toolCall" && part.name === SUGGEST));

    async function decide(ended: Answer): Promise<Extract<Answer["content"][number], { type: "toolCall" }> | undefined> {
      const limit = AbortSignal.timeout(waitMs);
      const signal = options?.signal ? AbortSignal.any([options.signal, limit]) : limit;
      const messages = [...context.messages, ended, { role: "user" as const, content: NUDGE_LACK, timestamp: Date.now() }];
      const stopped = new Promise<undefined>((ok) => signal.addEventListener("abort", () => ok(undefined), { once: true }));
      const asked = (async () => {
        for await (const event of mend(await asking(model, { ...context, messages, tools: [tool!] }, { ...options, signal }), () => undefined)) {
          if (event.type !== "done") continue;
          return event.message.content.find((part) => part.type === "toolCall" && part.name === SUGGEST && (part.arguments as { action?: unknown }).action === "suggest") as Extract<Answer["content"][number], { type: "toolCall" }> | undefined;
        }
        return undefined;
      })().catch(() => undefined);
      return Promise.race([asked, stopped]);
    }

    const pump = async () => {
      for await (const event of await answering(model, context, options)) {
        if (event.type !== "done" || !able || event.reason !== "stop" || !lacks(textOf(event.message))) { out.push(event); continue; }
        const call = await decide(event.message);
        noted(call !== undefined);
        if (!call) { out.push(event); continue; }
        const contentIndex = event.message.content.length;
        const message: Answer = { ...event.message, content: [...event.message.content, call], stopReason: "toolUse" };
        out.push({ type: "toolcall_start", contentIndex, partial: message });
        out.push({ type: "toolcall_end", contentIndex, toolCall: call, partial: message });
        out.push({ type: "done", reason: "toolUse", message });
      }
      out.close();
    };
    void pump().catch((error: unknown) => out.close(error ?? new Error("o pedido ao modelo falhou")));
    return out;
  };
}
