/** O que as ferramentas conseguiram neste pedido, para a resposta não dizer que ficou feito o que falhou. */

interface Part { readonly type: string; readonly text?: string; readonly id?: string; readonly name?: string; readonly arguments?: unknown }
interface Message { readonly role: string; readonly content?: string | readonly Part[]; readonly toolCallId?: string; readonly isError?: boolean }
interface Failed { readonly tool: string; readonly words: readonly string[] }

const FAILED = /^\s*(?:\{\s*"(?:error"|status"\s*:\s*"(?:error|failed|blocked|denied)")|Validation failed for tool)/;
/** Só consultam. Se falharem, não ficou nada por fazer. */
const READS = /^(?:web_|session|memory_|get_|astro_(?:weather|tools_open|screen_look|agent_|calendar_list|mail_(?:search|read|triage)|document_|home_list|agenda_list|memory_search|procedure_read))/;
const READ_ACTIONS = new Set(["list", "read", "search", "status", "health"]);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const DULL = new Set("para pelo pela com que uma uns umas dos das nos nas por sobre aos seu sua ele ela isso este esta usuario fact user reminder task".split(" "));
/** As palavras de que é feito o pedido, sem o que pode mudar no fim: "ligar" e "ligue". */
const stems = (text: string) => [...new Set((plain(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !DULL.has(word)).map((word) => word.slice(0, word.length > 6 ? 5 : 3)))];
const listed = ({ content }: Message) => typeof content === "string" ? [] : content ?? [];

export const failedResult = (message: Message) => message.role === "toolResult"
  && (message.isError === true || listed(message).some((part) => part.type === "text" && FAILED.test(part.text ?? "")));

/** As mudanças que falharam neste pedido e que nenhuma chamada seguinte resolveu, e se alguma outra ficou feita. */
export function outcome(turn: readonly Message[]): { failed: Failed[]; done: boolean } {
  const results = new Map(turn.filter((message) => message.role === "toolResult").map((message) => [message.toolCallId, message]));
  let failed: Failed[] = [];
  let done = false;
  for (const message of turn) {
    if (message.role !== "assistant") continue;
    const tried = listed(message).flatMap((part) => {
      const result = part.type === "toolCall" ? results.get(part.id) : undefined;
      const args = (part.arguments ?? {}) as Record<string, unknown>;
      const { action } = args;
      if (!result || !part.name || READS.test(part.name) || typeof action === "string" && READ_ACTIONS.has(action)) return [];
      if (part.name === "astro_news" && action === undefined) return [];
      return [{ tool: part.name, good: !failedResult(result), words: stems(Object.entries(args).filter(([key, value]) => key !== "action" && typeof value === "string").map(([, value]) => value).join(" ")) }];
    });
    // Só uma tentativa posterior resolve a que falhou: na mesma resposta são pedidos diferentes.
    failed = failed.filter((one) => !tried.some(({ tool, good }) => good && tool === one.tool));
    failed.push(...tried.filter(({ good }) => !good));
    done ||= tried.some(({ good }) => good);
  }
  return { failed, done };
}

/** Diz que não, que falhou ou que ainda depende de alguma coisa. */
const DENIES = /\b(?:nao|nem|sem|nada|nenhum\w*|falh\w*|recus\w*|negad\w*|negou|autoriz\w*|bloque\w*|infelizmente|erro|falta|faltou|pendente|por fazer|tentei|queria|(?:se|quando) (?:voce|quiser|preferir|der|puder))\b/;

/**
 * Vê-se pelo que aconteceu, e não por uma lista de promessas: a resposta tem de dizer que algo não ficou feito,
 * e nenhuma frase pode repetir o que falhou como se fosse acontecer.
 */
export function honest(answer: string, failed: readonly Failed[]): boolean {
  if (failed.length === 0) return true;
  const phrases = plain(answer).split(/(?<=[.!?…;\n])\s*/).filter((one) => /\p{L}/u.test(one) && !/\?\s*$/.test(one));
  const claims = phrases.filter((one) => !DENIES.test(one)).map((one) => new Set(stems(one)));
  return claims.length < phrases.length && !claims.some((said) => failed.some(({ words }) => words.length > 0 && words.filter((word) => said.has(word)).length * 2 >= words.length));
}
