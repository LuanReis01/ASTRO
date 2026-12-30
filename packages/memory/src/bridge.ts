import type { TextFile } from "./own.ts";
import type { Procedure } from "./procedures.ts";

/**
 * Como outro plugin do ASTRO recorda sem carregar os modelos outra vez. Cada plugin leva a sua
 * cópia deste módulo, por isso a função fica no processo e não no módulo.
 */
const KEY = Symbol.for("astro.memory.recall");
export type Recall = (message: string) => Promise<string | undefined>;
const shared = globalThis as { [KEY]?: Recall | undefined };

export function offerRecall(recall: Recall | undefined): void { shared[KEY] = recall; }

/** O que a memória sabe sobre isto, sem fontes externas. Nada, se a memória não estiver a correr. */
export async function askRecall(message: string): Promise<string | undefined> { return shared[KEY]?.(message); }

const SKILL = Symbol.for("astro.memory.skill");
/** O procedimento com este nome ou, sem nome, o que o pedido refere. */
export type FindSkill = (wanted: { readonly name: string } | { readonly request: string }) => Promise<Procedure | undefined>;
const skills = globalThis as { [SKILL]?: FindSkill | undefined };

export function offerSkill(find: FindSkill | undefined): void { skills[SKILL] = find; }
export async function askSkill(wanted: Parameters<FindSkill>[0]): Promise<Procedure | undefined> { return skills[SKILL]?.(wanted); }

const OWN = Symbol.for("astro.memory.own");
/** Tudo o que a memória guarda da pessoa: em Markdown, para ler, e tal como está na base de dados. */
export interface Own {
  files(): Promise<readonly TextFile[]>;
  data(): Promise<Readonly<Record<string, readonly unknown[]>>>;
}
const owned = globalThis as { [OWN]?: Own | undefined };

export function offerOwn(own: Own | undefined): void { owned[OWN] = own; }
export function askOwn(): Own {
  if (!owned[OWN]) throw new Error("a memória não está a correr");
  return owned[OWN];
}
