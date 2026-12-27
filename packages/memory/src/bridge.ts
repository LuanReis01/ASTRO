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
