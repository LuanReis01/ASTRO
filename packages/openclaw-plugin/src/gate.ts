import { join } from "node:path";
import {
  appendAudit, decide, describe, describeAll, isBrakeEngaged, recordApproval, RULES, type ApprovalRequest, type Rules, type ToolCall,
} from "@astro/policy";

export interface GateCall extends ToolCall {
  readonly runId?: string | undefined;
  readonly toolCallId?: string | undefined;
}

export interface GateResult {
  block?: boolean;
  blockReason?: string;
  requireApproval?: ApprovalRequest & { pluginId: string };
}

/** O Gateway só o preenche sozinho nos hooks normais. Sem ele, recusa os pedidos desta política. */
const PLUGIN_ID = "astro-policy";
const TITLE_MAX = 80;

const block = (reason: string): GateResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

export function createGate(dataDir: string, rules: Rules = RULES) {
  const brakePath = join(dataDir, "brake");
  const auditPath = join(dataDir, "audit.jsonl");

  const record = (call: GateCall, level: 1 | 2 | 3 | null, outcome: string, reason?: string) => {
    const action = call.params["action"];
    appendAudit(auditPath, {
      tool: call.toolName.slice(0, 200),
      action: typeof action === "string" ? action.slice(0, 200) : undefined,
      agent: call.agent,
      level,
      outcome,
      reason,
      runId: call.runId,
      toolCallId: call.toolCallId,
    });
  };

  /** Os pedidos à espera de resposta, por inteiro: o Gateway só mostra os primeiros 512 caracteres. */
  const waiting = new Map<string, Set<string>>();
  const wait = (toolCallId: string, text: string) => { waiting.set(toolCallId, (waiting.get(toolCallId) ?? new Set()).add(text)); };

  return {
    /** Nada, se dois pedidos à espera tiverem o mesmo identificador: podia mostrar-se o errado. */
    pending(toolCallId: string): string | undefined {
      const texts = waiting.get(toolCallId);
      return texts?.size === 1 ? [...texts][0] : undefined;
    },

    /** Corre antes de todos os outros hooks. Uma exceção aqui bloqueia a chamada. */
    evaluate(call: GateCall): GateResult | undefined {
      const decision = decide(call, rules, isBrakeEngaged(brakePath));
      record(call, decision.level, decision.outcome, "reason" in decision ? decision.reason : undefined);

      if (decision.outcome === "deny") return block(decision.reason);
      if (decision.outcome === "allow") return undefined;
      if (call.toolCallId) wait(call.toolCallId, describeAll(call.params));
      return {
        requireApproval: {
          pluginId: PLUGIN_ID,
          title: `ASTRO: autorizar ${call.toolName}`.slice(0, TITLE_MAX),
          description: describe(call.params),
          severity: "warning",
          allowedDecisions: ["allow-once", "deny"],
          timeoutMs: 600_000,
          onResolution: (resolution) => {
            if (call.toolCallId) waiting.delete(call.toolCallId);
            record(call, decision.level, `confirm:${resolution}`);
            if (resolution === "allow-once" && call.toolCallId) recordApproval(call.runId, call.toolCallId);
          },
        },
      };
    },

    /** Corre depois da aprovação: o travão pode ter sido puxado durante a espera. */
    recheckBrake(): GateResult | undefined {
      return isBrakeEngaged(brakePath) ? block("Travão de emergência ativo.") : undefined;
    },
  };
}
