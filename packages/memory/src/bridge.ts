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
