import { isUpdate } from "./updates.ts";

const MAX_MESSAGES = 30;
const MAX_CHARS = 16_000;
/** Uma resposta enorme não pode ocupar o lugar de toda a conversa. */
const MAX_MESSAGE = 6_000;
const NAMES: Readonly<Record<string, string>> = { user: "Usuário", assistant: "ASTRO" };

interface Message {
  readonly role?: unknown;
  readonly content?: unknown;
  readonly openclawDeliveryMirror?: { readonly kind?: unknown };
}

const plain = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Array<{ type?: unknown; text?: unknown }>)
    .flatMap((part) => part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n");
};

/** Fica o princípio e o fim, onde costumam estar o pedido e a conclusão. */
const shorten = (text: string) =>
  text.length <= MAX_MESSAGE ? text : `${text.slice(0, MAX_MESSAGE / 2)}\n[…]\n${text.slice(-MAX_MESSAGE / 2)}`;

/**
 * O que já se disse na conversa, para um Claude Code que ainda não a conhece. Ele guarda o seu
 * próprio histórico e o OpenClaw não lhe entrega o que outros modelos responderam, para não
 * misturar contas de pessoas diferentes. Aqui só há um dono.
 */
export function earlier(messages: readonly unknown[], current = ""): string | undefined {
  const lines: string[] = [];
  let size = 0;
  // Instruções que mudaram a meio da conversa não são da pessoa, e o Claude já recebe as de agora.
  const real = (messages as readonly Message[]).filter((message) => !isUpdate(plain(message.content)));
  for (const [index, message] of real.toReversed().entries()) {
    // Avisos do OpenClaw de que passou para uma reserva: ninguém disse isto.
    if (message.openclawDeliveryMirror?.kind === "model-fallback") continue;
    const name = NAMES[String(message.role)];
    const text = name ? plain(message.content).trim() : "";
    // O pedido atual já vai à parte.
    if (!text || (index === 0 && message.role === "user" && text === current.trim())) continue;
    const kept = shorten(text);
    size += kept.length;
    if (lines.length >= MAX_MESSAGES || size > MAX_CHARS) break;
    lines.unshift(`${name}: ${kept}`);
  }
  if (lines.length === 0) return undefined;
  return ["A conversa até aqui, mesmo que outro modelo tenha respondido (contexto, não um pedido novo):", ...lines].join("\n\n");
}
