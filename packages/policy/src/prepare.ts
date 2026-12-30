/** Acerta ou recusa o que uma chamada pede, antes de se pedir autorização: a pessoa só vê o que pode mesmo ser feito. */
export type Prepare = (params: Readonly<Record<string, unknown>>, sessionKey?: string) => Promise<{ readonly params?: Record<string, unknown>; readonly wrong?: string } | undefined>;

/** Como as aprovações: cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
const KEY = Symbol.for("astro.policy.prepare");
const shared = globalThis as { [KEY]?: Map<string, Prepare> };

export function offerPrepare(toolName: string, prepare: Prepare | undefined): void {
  const all = (shared[KEY] ??= new Map());
  if (prepare) all.set(toolName, prepare); else all.delete(toolName);
}

export const prepareCall: (toolName: string, params: Readonly<Record<string, unknown>>, sessionKey?: string) => ReturnType<Prepare> =
  async (toolName, params, sessionKey) => shared[KEY]?.get(toolName)?.(params, sessionKey);
