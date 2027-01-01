import { noteDeed } from "./diary.ts";

/** Onde aconteceu a ação. O modelo diz qual espera desfazer, e aqui confirma-se. */
export const UNDO_KINDS = ["home", "pc", "agenda", "calendar", "tasks", "watch", "documents", "notes", "memory"] as const;
export type UndoKind = (typeof UNDO_KINDS)[number];

export interface Done {
  readonly kind: UndoKind;
  /** O que se fez, para a pessoa ler: "mudar Luz do quarto". */
  readonly what: string;
  /** A resposta do ASTRO em que aconteceu. As ações da mesma resposta desfazem-se juntas. */
  readonly runId?: string | undefined;
  /** Faz-se sem perguntar mesmo depois de ler conteúdo externo, como uma lâmpada. Desfazer também. */
  readonly free?: true | undefined;
  /** Repõe como estava. Pode devolver um reparo, como um aparelho que não confirmou. */
  readonly undo?: (() => Promise<string | undefined | void>) | undefined;
  /** Sem `undo`: porque não se desfaz, ou o que fazer em vez disso. */
  readonly why?: string | undefined;
}
type Kept = Done & { readonly at: number };

const MOST = 40;
/** Mais tarde, "isso" já pode ser outra coisa, e a casa já pode estar de outra maneira. */
export const UNDO_MS = 60 * 60_000;

/** Cada plugin leva a sua cópia deste módulo, por isso a lista fica no processo. Perde-se ao reiniciar. */
const KEY = Symbol.for("astro.policy.undo");
const holder = globalThis as { [KEY]?: Kept[] };
const kept: Kept[] = (holder[KEY] ??= []);

/** Também se guarda o que não se desfaz: senão, "desfaz isso" desfazia a ação anterior, que não é a que a pessoa quer. */
export function keepUndo(done: Done, now = Date.now()): void {
  kept.push({ ...done, at: now });
  noteDeed(done.what);
  if (kept.length > MOST) kept.shift();
}

/** Tudo o que se fez na última resposta que mudou alguma coisa, do mais recente para o mais antigo. */
export function lastDone(now = Date.now()): readonly Kept[] {
  const last = kept.at(-1);
  if (!last || now - last.at > UNDO_MS) return [];
  return last.runId === undefined ? [last] : kept.filter(({ runId }) => runId === last.runId).reverse();
}

export interface Undone {
  readonly undone: readonly string[];
  readonly failed: readonly string[];
  readonly kept: readonly string[];
}

/** Desfaz estas ações, da última para a primeira. O que falhar fica na lista, para se poder tentar outra vez. */
export async function undoAll(actions: readonly Done[]): Promise<Undone> {
  const undone: string[] = [];
  const failed: string[] = [];
  const left: string[] = [];
  for (const action of actions) {
    const { what, undo, why } = action;
    const at = kept.indexOf(action as Kept);
    // Dois pedidos ao mesmo tempo não a desfazem duas vezes.
    if (at < 0) continue;
    kept.splice(at, 1);
    if (!undo) {
      left.push(why ? `${what}: ${why}` : what);
      continue;
    }
    try {
      const note = await undo();
      noteDeed(`desfazer: ${what}`);
      undone.push(note ? `${what} (${note})` : what);
    } catch (error) {
      failed.push(`${what}: ${(error as Error).message}`);
      kept.splice(Math.min(at, kept.length), 0, action as Kept);
    }
  }
  return { undone, failed, kept: left };
}
