import { DENIES, hasWord, ownWords, plain, sameDenial } from "./said.ts";

/** Mensagens da pessoa que ainda contam para saber o que ela disse. */
const MOST_SAID = 4;
const MOST_TALKS = 50;
/** "Sim" responde ao que se falou há pouco, e uma frase partida em duas chega em duas mensagens. */
const RECENT_MS = 2 * 60_000;
/** Parte das palavras que tem de ser dela. O resto é o modelo a escrever por outras palavras o que ela disse. */
const SHARE = 1 / 3;

interface Turn {
  readonly runId: string | undefined;
  /** Esta volta começou com uma mensagem da pessoa. */
  readonly hers: boolean;
  readonly said: ReadonlyArray<{ readonly text: string; readonly at: number }>;
  /** Já se leu conteúdo externo nesta volta. */
  outside: boolean;
}

/** Cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
const KEY = Symbol.for("astro.policy.asked");
const holder = globalThis as { [KEY]?: Map<string, Turn> };
const turns = (holder[KEY] ??= new Map());

/** Começa uma volta da conversa. `said` é o que a pessoa disse nela, ou nada se a volta não é dela (`personSaid`). */
export function beginTurn(sessionId: string, runId: string | undefined, said: string, now = Date.now()): void {
  const before = turns.get(sessionId)?.said ?? [];
  turns.delete(sessionId);
  turns.set(sessionId, { runId, hers: said !== "", said: said ? [...before, { text: said, at: now }].slice(-MOST_SAID) : before, outside: false });
  if (turns.size > MOST_TALKS) turns.delete(turns.keys().next().value!);
}

/** A conversa leu agora conteúdo externo. */
export function noteOutside(sessionId: string): void {
  const turn = turns.get(sessionId);
  if (turn) turn.outside = true;
}

const VERB = "guard|grav|memoriz|lembr|anot|registr|regist|adicion|acrescent|junt|bot|coloc|coloqu|inclu|cri|marc|marqu|agend|avis|mud|troc|troqu|alter|corrig|corrij|atualiz|pass|adi|remarc|remarqu"
  + "|cancel|desmarc|desmarqu|tir|remov|risc|risqu|conclu|termin|acab|planej|organiz|acompanh|vigi|mant|lig|deslig|acend|apag|abr|fech|desfaz|desfac|volt|compr";
/** Pedir que se faça alguma coisa. "Março" e "segunda" não são pedidos, por isso conta a palavra inteira. */
const ORDER = new RegExp(`^(?:(?:${VERB})(?:a|e|i|ar|er|ir|ue|am|em|ei|ado|ada|enha)?|poe|por|ponha|inclui(?:r)?|segue|seguir|siga|pare|parar|fiz|feito|paguei|preciso|desfaz)$`);

const orders = (text: string) => plain(text).some((word, i, all) => ORDER.test(word) && !DENIES.has(all[i - 1] ?? "") && !DENIES.has(all[i - 2] ?? ""));

/** Números, endereços e nomes próprios: estes a pessoa tem mesmo de os ter dito. O primeiro nome da frase leva sempre maiúscula. */
const exact = (text: string) => (text.trim().match(/\S+/g) ?? [])
  .filter((word, i) => /[\d@/]|\.\p{L}/u.test(word) || i > 0 && /^\P{L}*\p{Lu}/u.test(word)).flatMap(plain);

export interface Wanted {
  readonly sessionId: string | undefined;
  readonly runId: string | undefined;
  /** O que se vai escrever ou mudar. Nada, se a ação só leva um número. */
  readonly texts: readonly unknown[];
  /** O nome do que já existe e se vai mudar: basta que ela tenha dito uma palavra dele. */
  readonly about?: unknown;
  /** Falso: basta que o tenha dito, como um facto sobre si. */
  readonly order?: boolean;
}

/**
 * A pessoa pediu isto agora, por palavras dela. Serve para não lhe perguntar outra vez o que é simples e se desfaz, numa
 * conversa que já leu conteúdo externo. Se foi nesta volta que o leu, o pedido pode vir de lá, e pergunta-se.
 * Só diz que sim com provas: sem elas, quem chama pede a autorização.
 */
export function ownerAsked({ sessionId, runId, texts, about, order = true }: Wanted, now = Date.now()): boolean {
  const turn = sessionId === undefined ? undefined : turns.get(sessionId);
  if (!turn?.hers || turn.outside || turn.runId === undefined || turn.runId !== runId) return false;
  if (order && !turn.said.some(({ text, at }) => now - at <= RECENT_MS && orders(text))) return false;
  const heard = turn.said.map(({ text }) => plain(text));
  const said = (word: string) => heard.some((message) => hasWord(message, word));
  if (about !== undefined && !ownWords(String(about)).some(said)) return false;
  return texts.map(String).every((text) => {
    const own = ownWords(text);
    return exact(text).every(said) && own.length > 0 && own.filter(said).length >= own.length * SHARE && sameDenial(text, heard);
  });
}
