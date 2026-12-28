import type { ToolCall } from "./decide.ts";

export type PolicyCall = ToolCall & { readonly runId?: string | undefined };

/** Como as aprovações: cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
const KEY = Symbol.for("astro.policy.verdict");
const STOPPED = Symbol.for("astro.policy.stopped");
const shared = globalThis as { [KEY]?: (call: PolicyCall) => boolean; [STOPPED]?: () => boolean };

/** O plugin da política diz aqui como decide. */
export function offerVerdict(allows: (call: PolicyCall) => boolean): void {
  shared[KEY] = allows;
}

/**
 * Para o que um plugin faz sem passar pelo modelo: a mesma decisão, o mesmo registo e o mesmo travão.
 * Sem a política carregada, ou se ela falhar, a resposta é não.
 */
export function allowedByPolicy(call: PolicyCall): boolean {
  try {
    return shared[KEY]?.(call) === true;
  } catch {
    return false;
  }
}

export function offerStopped(stopped: () => boolean): void { shared[STOPPED] = stopped; }

/** O dono parou tudo? Para o trabalho que corre sozinho não começar. */
export const isStopped = (): boolean => shared[STOPPED]?.() === true;
