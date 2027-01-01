/** Quem guarda coisas da pessoa diz aqui como as apaga todas. Cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
export const HOLDERS = ["memory", "documents", "notes"] as const;
export type Holder = (typeof HOLDERS)[number];

const KEY = Symbol.for("astro.policy.erase");
const shared = globalThis as { [KEY]?: Map<Holder, () => Promise<void>> };

export function offerErase(holder: Holder, erase: () => Promise<void>): void { (shared[KEY] ??= new Map()).set(holder, erase); }

/** Apaga tudo o que este guarda. Falha se ele não estiver a correr: nunca se diz que se apagou o que ficou. */
export async function erase(holder: Holder): Promise<void> {
  const run = shared[KEY]?.get(holder);
  if (!run) throw new Error(`${holder} não está a correr`);
  await run();
}
