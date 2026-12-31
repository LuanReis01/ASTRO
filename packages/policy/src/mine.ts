/**
 * Os pedidos que chegaram pela página do dono. O OpenClaw não diz a quem responde sem o modelo quem escreveu:
 * a página, que tem acesso total, marca o pedido antes de o enviar. Sem marca, segue para o modelo, que o sabe.
 */
const MINE_MS = 60_000;

/** Uma resposta dada sem o modelo. */
interface Direct {
  readonly kind: string;
  readonly at: number;
  /** O que o modelo deve saber dela, da próxima vez que for chamado. */
  readonly note: string;
}

/** Cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
const KEY = Symbol.for("astro.policy.mine");
const DIRECT = Symbol.for("astro.policy.direct");
const SPOKEN = Symbol.for("astro.policy.spoken");
const LONG = Symbol.for("astro.policy.long");
const shared = globalThis as { [KEY]?: Map<string, number>; [SPOKEN]?: Set<string>; [LONG]?: Set<string>; [DIRECT]?: Map<string, Direct[]> };
const mine = () => (shared[KEY] ??= new Map());
const direct = () => (shared[DIRECT] ??= new Map());

export function markMine(runId: unknown, now = Date.now()): void {
  for (const [id, at] of mine()) if (now - at > MINE_MS) mine().delete(id);
  if (typeof runId === "string" && runId.length <= 100) mine().set(runId, now);
}

export function isMine(runId: string | undefined, now = Date.now()): boolean {
  const at = runId === undefined ? undefined : mine().get(runId);
  return at !== undefined && now - at <= MINE_MS;
}

const MOST_SPOKEN = 50;
const remember = (known: Set<string>, runId: string) => {
  known.delete(runId);
  known.add(runId);
  if (known.size > MOST_SPOKEN) known.delete(known.values().next().value!);
};
/** Este pedido foi dito em voz alta: quem o disse não quer ficar calado à espera. */
export const markSpoken = (runId: string): void => remember(shared[SPOKEN] ??= new Set(), runId);
/** A este responde o próprio Claude, que pode demorar: não se deita fora por a pessoa dizer outra coisa. */
export const markLong = (runId: string): void => remember(shared[LONG] ??= new Set(), runId);
export const isLong = (runId: string | undefined): boolean => runId !== undefined && shared[LONG]?.has(runId) === true;
export const isSpoken = (runId: string | undefined): boolean => runId !== undefined && shared[SPOKEN]?.has(runId) === true;

const MOST_TALKS = 50;
const MOST_NOTES = 5;
/** Tempo em que "e amanhã?" ainda continua a pergunta anterior. */
const FOLLOW_MS = 3 * 60_000;

/** Respondeu-se sem o modelo nesta conversa. */
export function answered(sessionKey: string, kind: string, note: string, now = Date.now()): void {
  const before = direct().get(sessionKey) ?? [];
  direct().delete(sessionKey);
  direct().set(sessionKey, [...before, { kind, at: now, note }].slice(-MOST_NOTES));
  if (direct().size > MOST_TALKS) direct().delete(direct().keys().next().value!);
}

/** De que era a última resposta, se foi mesmo agora e o modelo não falou depois dela. */
export function lastAnswered(sessionKey: string | undefined, now = Date.now()): string | undefined {
  const last = sessionKey === undefined ? undefined : direct().get(sessionKey)?.at(-1);
  return last && now - last.at < FOLLOW_MS ? last.kind : undefined;
}

/** O OpenClaw esconde do modelo as respostas que não são dele. Sem isto, veria perguntas por responder. Cada uma diz-se uma vez. */
export function takeAnswered(sessionKey: string | undefined): string | undefined {
  const notes = sessionKey === undefined ? undefined : direct().get(sessionKey);
  if (!notes?.length) return undefined;
  direct().delete(sessionKey!);
  return `Você já respondeu, antes desta mensagem: ${notes.map(({ note }) => note).join("; ")}. Não repita.`;
}
