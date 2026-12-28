import { describe, recordApproval, type ApprovalRequest } from "@astro/policy";
import type { Appliance } from "./home.ts";

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
}

export interface GuardResult { requireApproval?: ApprovalRequest }

const ask = (title: string, params: GuardCall["params"], runId: string | undefined, toolCallId: string): GuardResult => ({
  requireApproval: {
    title, description: describe(params), severity: "warning", allowedDecisions: ["allow-once", "deny"], timeoutMs: 600_000,
    onResolution: (decision) => { if (decision === "allow-once") recordApproval(runId, toolCallId); },
  },
});

/**
 * Uma lâmpada muda-se sem perguntar. Numa tomada pode estar um aquecedor: se a conversa já leu
 * conteúdo de fora, que podia estar a dar ordens, quem decide é a pessoa.
 */
export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, find: (name: string | undefined) => Promise<Appliance>) {
  return async ({ toolName, params, toolCallId, runId, sessionId }: GuardCall): Promise<GuardResult | undefined> => {
    // Guardar e apagar uma rotina pede sempre autorização, na política. Correr já foi autorizado, mas não por uma página lida.
    const running = toolName === "astro_home_routine" && params["action"] === "run";
    if ((toolName !== "astro_home_set" && !running) || toolCallId === undefined) return undefined;
    if (sessionId !== undefined && !(await isExposed(sessionId))) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    if (running) return ask("ASTRO: correr esta rotina da casa?", params, runId, toolCallId);
    const wanted = typeof params["device"] === "string" ? params["device"] : undefined;
    // Se não se encontra, a ferramenta explica porquê. E sem aprovação registada só mexe em lâmpadas.
    const device = await find(wanted).catch(() => undefined);
    if (!device || device.kind === "light") return undefined;
    return ask("ASTRO: mexer neste aparelho?", params, runId, toolCallId);
  };
}
