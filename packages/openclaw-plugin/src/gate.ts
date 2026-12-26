import { join } from "node:path";
import { appendAudit, decide, isBrakeEngaged, RULES, type Rules, type ToolCall } from "@astro/policy";

export interface GateCall extends ToolCall {
  readonly runId?: string | undefined;
  readonly toolCallId?: string | undefined;
}

export interface GateResult {
  block?: boolean;
  blockReason?: string;
  requireApproval?: {
    title: string;
    description: string;
    severity: "warning";
    allowedDecisions: Array<"allow-once" | "deny">;
    timeoutMs: number;
    onResolution: (decision: string) => void;
  };
}

/** Limites do Gateway para o texto de aprovação. */
const TITLE_MAX = 80;
const DESCRIPTION_MAX = 512;
const TRUNCATED = " [CORTADO: não aprovar sem ver o resto]";

const block = (reason: string): GateResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

/** Mostra os parâmetros sem caracteres invisíveis que possam enganar quem aprova. */
export function describe(params: Readonly<Record<string, unknown>>): string {
  const text = JSON.stringify(params).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "\u{FFFD}");
  if (text.length <= DESCRIPTION_MAX) return text;
  return text.slice(0, DESCRIPTION_MAX - TRUNCATED.length) + TRUNCATED;
}

export function createGate(dataDir: string, rules: Rules = RULES) {
  const brakePath = join(dataDir, "brake");
  const auditPath = join(dataDir, "audit.jsonl");

  const record = (call: GateCall, level: 1 | 2 | 3 | null, outcome: string, reason?: string) => {
    const action = call.params["action"];
    appendAudit(auditPath, {
      tool: call.toolName.slice(0, 200),
      action: typeof action === "string" ? action.slice(0, 200) : undefined,
      level,
      outcome,
      reason,
      runId: call.runId,
      toolCallId: call.toolCallId,
    });
  };

  return {
    /** Corre antes de todos os outros hooks. Uma exceção aqui bloqueia a chamada. */
    evaluate(call: GateCall): GateResult | undefined {
      const decision = decide(call, rules, isBrakeEngaged(brakePath));
      record(call, decision.level, decision.outcome, "reason" in decision ? decision.reason : undefined);

      if (decision.outcome === "deny") return block(decision.reason);
      if (decision.outcome === "allow") return undefined;
      return {
        requireApproval: {
          title: `ASTRO: autorizar ${call.toolName}`.slice(0, TITLE_MAX),
          description: describe(call.params),
          severity: "warning",
          allowedDecisions: ["allow-once", "deny"],
          timeoutMs: 600_000,
          onResolution: (resolution) => record(call, decision.level, `confirm:${resolution}`),
        },
      };
    },

    /** Corre depois da aprovação: o travão pode ter sido puxado durante a espera. */
    recheckBrake(): GateResult | undefined {
      return isBrakeEngaged(brakePath) ? block("Travão de emergência ativo.") : undefined;
    },
  };
}
