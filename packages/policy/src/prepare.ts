import { slipOf } from "./slips.ts";

/** Acerta ou recusa o que uma chamada pede, antes de se pedir autorização: a pessoa só vê o que pode mesmo ser feito. */
export type Prepare = (params: Readonly<Record<string, unknown>>, sessionKey?: string) => Promise<{ readonly params?: Record<string, unknown>; readonly wrong?: string } | undefined>;

/** Como as aprovações: cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
const KEY = Symbol.for("astro.policy.prepare");
const shared = globalThis as { [KEY]?: Map<string, Prepare> };

const SAID = Symbol.for("astro.policy.latest");
const heard = ((globalThis as { [SAID]?: Map<string, string> })[SAID] ??= new Map());
const MOST_TALKS = 50;

/** Guarda o que a pessoa disse nesta volta (`personSaid`), para acertar o que o modelo pedir a seguir. */
export function noteSaid(sessionKey: string, said: string): void {
  heard.delete(sessionKey);
  heard.set(sessionKey, said);
  if (heard.size > MOST_TALKS) heard.delete(heard.keys().next().value!);
}
export const lastSaid = (sessionKey: string | undefined): string => (sessionKey === undefined ? undefined : heard.get(sessionKey)) ?? "";

export function offerPrepare(toolName: string, prepare: Prepare | undefined): void {
  const all = (shared[KEY] ??= new Map());
  if (prepare) all.set(toolName, prepare); else all.delete(toolName);
}

export const prepareCall: (toolName: string, params: Readonly<Record<string, unknown>>, sessionKey?: string) => ReturnType<Prepare> =
  async (toolName, params, sessionKey) => {
    const wrong = slipOf(toolName, params, lastSaid(sessionKey), shared[KEY]?.has("astro_home_routine") === true);
    return wrong === undefined ? shared[KEY]?.get(toolName)?.(params, sessionKey) : { wrong };
  };
