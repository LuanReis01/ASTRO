import { AGENT_TOOLS, type Agent } from "./agents.ts";
import type { Rules } from "./rules.ts";

/** 1: autonomia. 2: confirmação. 3: confirmação com o PIN. */
export type Level = 1 | 2 | 3;

export interface ToolCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  /** O agente especializado que chama. Nada, se é o ASTRO principal. */
  readonly agent?: Agent | undefined;
}

export type Decision =
  | { readonly outcome: "allow"; readonly level: 1 }
  | { readonly outcome: "confirm"; readonly level: 2 | 3 }
  | { readonly outcome: "deny"; readonly level: null; readonly reason: string };

function levelOf(call: ToolCall, rules: Rules): Level | null {
  // hasOwn evita que nomes como "constructor" encontrem algo no protótipo.
  if (!Object.hasOwn(rules, call.toolName)) return null;
  const rule = rules[call.toolName];
  if (rule === undefined) return null;
  if (typeof rule === "number") return rule;
  if ("only" in rule) return rule.only === call.agent ? rule.level : null;

  const action = call.params["action"] ?? rule.omitted;
  if (typeof action !== "string" || !Object.hasOwn(rule.actions, action)) return null;
  return rule.actions[action] ?? null;
}

/** Decide só com o nome, a ação, o agente e as regras. O texto lido pelo agente nunca entra aqui. */
export function decide(call: ToolCall, rules: Rules, brakeEngaged: boolean): Decision {
  if (brakeEngaged) {
    return { outcome: "deny", level: null, reason: "Travão de emergência ativo." };
  }
  if (call.agent !== undefined && !(AGENT_TOOLS[call.agent] as readonly string[]).includes(call.toolName)) {
    return { outcome: "deny", level: null, reason: "Esta ferramenta não é deste agente." };
  }
  const level = levelOf(call, rules);
  if (level === null) return { outcome: "deny", level, reason: "Ferramenta ou ação não classificada." };
  return level === 1 ? { outcome: "allow", level } : { outcome: "confirm", level };
}
