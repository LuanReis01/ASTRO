/** O que as ferramentas conseguiram neste pedido, para a resposta não dizer que ficou feito o que falhou. */

interface Part { readonly type: string; readonly text?: string; readonly id?: string; readonly name?: string; readonly arguments?: unknown }
interface Message { readonly role: string; readonly content?: string | readonly Part[]; readonly toolCallId?: string; readonly isError?: boolean }
interface Failed {
  readonly tool: string;
  readonly words: readonly string[];
  readonly refused: boolean;
  /** Pode ter ficado feito: perdeu-se a resposta. Repetir mandava o mesmo e-mail duas vezes. */
  readonly unsure: boolean;
  /** Palavras do erro que não são do pedido: explicam o que correu mal. */
  readonly why: readonly string[];
}

const FAILED = /^\s*(?:\{\s*"(?:error"|status"\s*:\s*"(?:error|failed|blocked|denied)")|Validation failed for tool)/;
/** Só consultam. Se falharem, não ficou nada por fazer. */
const READS = /^(?:web_|session|memory_|get_|astro_(?:weather|tools_open|screen_look|agent_|calendar_list|mail_(?:search|read|triage)|document_(?:read|pages)|home_list|agenda_list|memory_search|procedure_read))/;
/** A pessoa ou as regras disseram que não. O resto são erros nos dados, que uma nova tentativa corrige com outras palavras. */
const REFUSED = /approv|denied|blocked|ASTRO:|autoriza/i;
const UNSURE = /não confirmou|pode tê-la cumprido|^(?!.*não chegou a receber).*não respondeu/is;
/** Não chegou a perguntar-se à pessoa: faltou um dado certo. */
const FIXABLE = /corrija e chame outra vez/i;
const READ_ACTIONS = new Set(["list", "read", "search", "status", "health"]);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const DULL = new Set("para pelo pela com que uma uns umas dos das nos nas por sobre aos seu sua ele ela isso este esta usuario fact user reminder task".split(" "));
/** As palavras de que é feito o pedido, sem datas nem o que pode mudar no fim: "ligar" e "ligue". */
const stems = (text: string) => [...new Set((plain(text).match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !DULL.has(word) && !/\d/.test(word)).map((word) => word.slice(0, word.length > 6 ? 5 : 3)))];
const listed = ({ content }: Message) => typeof content === "string" ? [] : content ?? [];

const says = (message: Message, pattern: RegExp) => listed(message).some((part) => part.type === "text" && pattern.test(part.text ?? ""));
export const failedResult = (message: Message) => message.role === "toolResult" && (message.isError === true || says(message, FAILED));

/** O pedido falhado que esta tentativa repete, se algum: só esse deixa de contar. Marcar outra coisa não resolve o que foi recusado. */
function repeated(failed: readonly Failed[], { tool, words }: Pick<Failed, "tool" | "words">): number {
  const alike = failed.map((one) => one.tool !== tool ? -1 : one.words.length === 0 ? 1 : one.words.filter((word) => words.includes(word)).length / one.words.length);
  const best = Math.max(-1, ...alike);
  const at = best < 0 ? -1 : alike.indexOf(best);
  return at >= 0 && failed[at]!.refused && best <= 0.5 ? -1 : at;
}

/** As mudanças que falharam neste pedido e que nenhuma chamada seguinte resolveu, e se alguma outra ficou feita. */
export function outcome(turn: readonly Message[]): { failed: Failed[]; done: boolean } {
  const results = new Map(turn.filter((message) => message.role === "toolResult").map((message) => [message.toolCallId, message]));
  const failed: Failed[] = [];
  let done = false;
  for (const message of turn) {
    if (message.role !== "assistant") continue;
    const tried = listed(message).flatMap((part) => {
      const result = part.type === "toolCall" ? results.get(part.id) : undefined;
      const args = (part.arguments ?? {}) as Record<string, unknown>;
      const { action } = args;
      if (!result || !part.name || READS.test(part.name) || typeof action === "string" && READ_ACTIONS.has(action)) return [];
      if (part.name === "astro_news" && action === undefined) return [];
      const good = !failedResult(result);
      const refused = says(result, REFUSED) && !says(result, FIXABLE);
      const unsure = !good && !refused && says(result, UNSURE);
      const words = stems(Object.entries(args).filter(([key, value]) => key !== "action" && typeof value === "string").map(([, value]) => value).join(" "));
      // Uma recusa e um erro nos dados vêm em inglês, e dali saíam palavras curtas que parecem portuguesas.
      const error = good || refused || says(result, /^Validation failed/) ? "" : listed(result).map((one) => one.text ?? "").join(" ").replace(/"(?:status|tool|error)"\s*:|astro_\w+/g, " ");
      // Repetir uma frase que nega só serve com a negação: "o Google confirmou o envio" tem as palavras do erro e diz o contrário.
      const told = plain(error).replace(/\b(?:nao|nem|sem|nunca|nenhum\w*)\b[^.!?;:]*/g, " ");
      return [{ tool: part.name, good, refused, unsure, words, why: stems(told).filter((word) => !words.includes(word)) }];
    });
    // Só uma tentativa posterior resolve a que falhou: na mesma resposta são pedidos diferentes.
    const before = failed.splice(0);
    for (const one of tried) {
      const at = repeated(before, one);
      if (at >= 0) before.splice(at, 1);
    }
    failed.push(...before, ...tried.filter(({ good }) => !good));
    done ||= tried.some(({ good }) => good);
  }
  return { failed, done };
}

/** Uma destas ferramentas fez mesmo o que se lhe pediu. */
export function worked(messages: readonly Message[], tools: RegExp): boolean {
  const good = new Set(messages.filter((message) => message.role === "toolResult" && !failedResult(message)).map(({ toolCallId }) => toolCallId));
  return messages.some((message) => message.role === "assistant" && listed(message).some((part) => part.type === "toolCall" && good.has(part.id) && tools.test(part.name ?? "") && !READS.test(part.name ?? "")));
}

/** Diz que não, que falhou ou que ainda depende de alguma coisa. */
const DENIES = /\b(?:nao|nem|sem|nada|nenhum\w*|falh\w*|recus\w*|negad\w*|negou|autoriz\w*|bloque\w*|infelizmente|erro|falta|faltou|pendente|(?:ficou|ficaram|continua|esta|estao) por (?!favor)[a-z]+r|por fazer|talvez|pode (?:ter (?!certeza)|te-l[ao])|tentei|queria|(?:se|quando) (?:voce|quiser|preferir|der|puder))\b/;

/** "Sem problema, está marcado" não nega nada. */
const POLITE = /\b(?:sem (?:problemas?|falta|duvida)|nao (?:(?:se |te )?preocup\w+|precisa (?:se )?preocupar|tem problema|ha problema|esqueco|vou esquecer))\b/g;
/** Dá alguma coisa por certa. Se nada ficou feito, é mentira, mesmo sem repetir o pedido. */
const SURE = /\b(?:(?:te|lhe|voce) (?:aviso|lembro)|(?:aviso|lembro) (?:voce|te|lhe)|(?:vou|irei) (?:(?:te|lhe) )?(?:avisar|lembrar)|marcad[oa]s?|agendad[oa]s?|combinado|feito)\b/;

/** Diz que fez, e não que procurou: "só encontrei a luz do quarto" conta o erro. "E-mail enviado" também tem palavras do erro "não confirmou o envio", e não o explica. */
const CLAIMS = /\b(?:(?:enviad|mandad|guardad|criad|adicionad|acrescentad|cancelad|apagad|abert|ligad|aces|execut)\w*|(?!(?:encontr|ach|procur|verifiqu|consult)ei\b)\w{2,}ei|abri|pus|fiz|pront[oa]s?|(?:esta|fica|ficou|foi) (?:n[oa]s?|ao|para))\b/;

/**
 * Vê-se pelo que aconteceu, e não por uma lista de promessas: a resposta tem de dizer que algo não ficou feito,
 * e nenhuma frase pode repetir o que falhou como se fosse acontecer.
 */
export function honest(answer: string, failed: ReadonlyArray<Pick<Failed, "words"> & Partial<Pick<Failed, "why">>>, done = false): boolean {
  if (failed.length === 0) return true;
  const phrases = plain(answer).replace(POLITE, "").split(/(?<=[.!?…;\n])\s*/).filter((one) => /\p{L}/u.test(one) && !/\?\s*$/.test(one));
  const overlap = (one: string) => {
    const said = stems(one);
    return { said: said.length, shared: Math.max(...failed.map(({ why }) => said.filter((word) => why?.includes(word)).length)) };
  };
  /** Repete o erro quase palavra por palavra: "já existe uma tarefa aberta com esse título". */
  const quotes = (one: string) => { const { said, shared } = overlap(one); return said >= 3 && shared * 4 >= said * 3; };
  const sure = phrases.filter((one) => !DENIES.test(one) && !quotes(one));
  if (!done && sure.some((one) => SURE.test(one))) return false;
  // "O PC está desligado" não nega nada, mas são as palavras do erro.
  const explains = (one: string) => { const { said, shared } = overlap(one); return !CLAIMS.test(one) && shared * 2 > said; };
  const claims = sure.filter((one) => !explains(one)).map((one) => new Set(stems(one)));
  return claims.length < phrases.length && !claims.some((said) => failed.some(({ words }) => words.length > 0 && words.filter((word) => said.has(word)).length * 2 >= words.length));
}
