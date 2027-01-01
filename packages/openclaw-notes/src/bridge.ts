/** Cada plugin leva a sua cópia deste módulo, por isso o que se oferece fica no processo. */
const KEY = Symbol.for("astro.notes.vault");
export interface VaultFile { readonly path: string; readonly size: number; bytes(): Promise<Buffer> }
type All = () => Promise<readonly VaultFile[]>;
const shared = globalThis as { [KEY]?: All | undefined };

export function offerVault(all: All | undefined): void { shared[KEY] = all; }
/** Tudo o que está no cofre. Falha se ele não estiver a correr: nunca se diz que se levou o que ficou. */
export async function askVault(): Promise<readonly VaultFile[]> {
  if (!shared[KEY]) throw new Error("o cofre não está a correr");
  return shared[KEY]();
}
