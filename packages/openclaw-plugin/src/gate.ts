import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  appendAudit, decide, describe, describeAll, grant, hasBankData, isBrakeEngaged, isTalk, ownerAsked, prepareCall, recordApproval, RULES, UNANSWERED, type ApprovalRequest, type Rules, type ToolCall,
} from "@astro/policy";
import type { Later } from "./later.ts";

export interface GateCall extends ToolCall {
  readonly runId?: string | undefined;
  readonly toolCallId?: string | undefined;
  readonly sessionKey?: string | undefined;
  readonly sessionId?: string | undefined;
  /** Diz se a pessoa, ou o próprio pedido, já desistiu. */
  readonly signal?: AbortSignal | undefined;
}

export interface GateResult {
  /** O que passa a correr, quando se acertou a chamada antes de perguntar. */
  params?: Record<string, unknown>;
  block?: boolean;
  blockReason?: string;
  requireApproval?: ApprovalRequest & { pluginId: string };
}

interface Waiting { readonly text: string; readonly level: 2 | 3; unlockedUntil: number }
/** De onde veio o "sim" do dono: da lista "Por autorizar" ou de um botão da página. */
export type From = "later" | "page";
interface Granted { readonly toolName: string; readonly params: Later["params"]; readonly from: From; readonly until: number }
type Seen = Pick<Later, "toolName" | "params" | "level" | "sessionKey"> & { readonly signal: AbortSignal | undefined };

/** O Gateway só o preenche sozinho nos hooks normais. Sem ele, recusa os pedidos desta política. */
const PLUGIN_ID = "astro-policy";
const TITLE_MAX = 80;
/** Entre o PIN certo e a autorização passa um instante. */
const UNLOCKED_MS = 60_000;
const SEEN_MAX = 200;

/** Mudar um compromisso pergunta-se sempre, menos quando o dono o acabou de pedir por palavras suas: só mexe no que é dele, e desfaz-se. */
const wasAsked = ({ toolName, params, runId, sessionId }: GateCall) => toolName === "astro_calendar_change" && params["action"] === "update"
  && ownerAsked({ sessionId, runId, texts: ["new_title", "location", "notes"].flatMap((name) => params[name] || []), about: params["event"] });

const block = (reason: string): GateResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

/** `keep` recebe os pedidos a que ninguém respondeu, para se decidirem mais tarde. */
export function createGate(dataDir: string, { rules = RULES, keep }: { rules?: Rules; keep?: (request: Omit<Later, "id" | "askedAt">) => void } = {}) {
  // O travão da VM para o serviço e só se solta lá. O da página deixa-o vivo, para a página o poder soltar.
  const brakePath = join(dataDir, "brake");
  const pausePath = join(dataDir, "pausa");
  const auditPath = join(dataDir, "audit.jsonl");
  const stopped = () => isBrakeEngaged(brakePath) || isBrakeEngaged(pausePath);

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

  const idOf = (runId: string | undefined, toolCallId: string) => `${runId ?? ""}\n${toolCallId}`;
  /** Os pedidos à espera de resposta, por inteiro: o Gateway só mostra os primeiros 512 caracteres. */
  const waiting = new Map<string, Set<Waiting>>();
  /** Nada, se dois pedidos à espera tiverem o mesmo identificador: podia ser o errado. */
  const only = (toolCallId: string): Waiting | undefined => {
    const found = waiting.get(toolCallId);
    return found?.size === 1 ? [...found][0] : undefined;
  };
  /** Chamadas de nível 3 autorizadas com o PIN. */
  const proven = new Set<string>();
  /** O que o dono autorizou mais tarde, e que corre já a seguir. */
  let granted: Granted[] = [];
  /** As últimas chamadas de uma conversa, para guardar as que ficarem sem resposta. */
  const seen = new Map<string, Seen>();

  const see = ({ toolName, params, runId, toolCallId, sessionKey, agent, signal }: GateCall, level: 1 | 2 | 3) => {
    // O que não vem de uma conversa do dono, como uma tarefa agendada ou um teste no terminal, não fica para depois.
    if (!runId || !toolCallId || !isTalk(sessionKey) || agent || sessionKey.includes(":subagent:")) return;
    seen.set(idOf(runId, toolCallId), { toolName, params: structuredClone(params), level, sessionKey, signal });
    if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value!);
  };

  /** Ninguém respondeu. Se quem pediu também não desistiu, o pedido fica para depois. */
  const unanswered = (runId: string | undefined, toolCallId: string) => {
    const call = seen.get(idOf(runId, toolCallId));
    if (!call || call.signal?.aborted || stopped()) return;
    seen.delete(idOf(runId, toolCallId));
    const { signal: _, ...request } = call;
    keep?.(request);
  };

  const takeGranted = ({ toolName, params }: GateCall): From | undefined => {
    granted = granted.filter(({ until }) => until > Date.now());
    const at = granted.findIndex((one) => one.toolName === toolName && isDeepStrictEqual(one.params, params));
    return at < 0 ? undefined : granted.splice(at, 1)[0]!.from;
  };

  return {
    stopped,
    unanswered,

    /** Para tudo já. As chamadas seguintes são recusadas, e as já aprovadas também. */
    stop(): void {
      writeFileSync(pausePath, "", { mode: 0o600 });
      granted = [];
      record({ toolName: "travao", params: {} }, null, "stop");
    },

    resume(): void {
      record({ toolName: "travao", params: {} }, null, "resume");
      rmSync(pausePath, { force: true });
    },

    pending: (toolCallId: string): string | undefined => only(toolCallId)?.text,

    /** O PIN estava certo: este pedido pode ser autorizado já a seguir. */
    unlock(toolCallId: string): boolean {
      const request = only(toolCallId);
      if (request?.level !== 3) return false;
      request.unlockedUntil = Date.now() + UNLOCKED_MS;
      return true;
    },

    /** O dono autorizou esta chamada. Vale para uma igual, no próximo minuto. */
    grant({ toolName, params }: Pick<Later, "toolName" | "params">, from: From = "later"): void {
      granted.push({ toolName, params, from, until: Date.now() + UNLOCKED_MS });
    },

    /** Corre antes de todos os outros hooks. Uma exceção aqui bloqueia a chamada. */
    evaluate(call: GateCall): GateResult | undefined {
      if (hasBankData(call.params)) {
        record(call, null, "deny", "Dados bancários.");
        return block("esta ação leva o número de uma conta ou de um cartão, e o usuário não quer que você use os dados bancários dele. Não insista.");
      }
      const decision = decide(call, rules, stopped());
      const { toolCallId, runId } = call;
      const from = decision.outcome !== "deny" && toolCallId ? takeGranted(call) : undefined;
      if (decision.outcome !== "deny" && toolCallId && from) {
        record(call, decision.level, `confirm:${from}`);
        if (decision.level === 3) proven.add(idOf(runId, toolCallId));
        grant(runId, toolCallId);
        return undefined;
      }
      record(call, decision.level, decision.outcome, "reason" in decision ? decision.reason : undefined);

      if (decision.outcome === "deny") return block(decision.reason);
      if (toolCallId && decision.level === 2 && wasAsked(call)) {
        record(call, 2, "confirm:asked");
        recordApproval(runId, toolCallId);
        return undefined;
      }
      see(call, decision.level);
      if (decision.outcome === "allow") return undefined;

      const { level } = decision;
      const request: Waiting = { text: describeAll(call.params), level, unlockedUntil: 0 };
      if (toolCallId) waiting.set(toolCallId, (waiting.get(toolCallId) ?? new Set()).add(request));
      return {
        requireApproval: {
          pluginId: PLUGIN_ID,
          title: `ASTRO: autorizar ${call.toolName}`.slice(0, TITLE_MAX),
          description: describe(call.params),
          severity: level === 3 ? "critical" : "warning",
          allowedDecisions: ["allow-once", "deny"],
          timeoutMs: 600_000,
          timeoutReason: UNANSWERED,
          onResolution: (resolution) => {
            if (toolCallId) {
              const same = waiting.get(toolCallId);
              same?.delete(request);
              if (!same?.size) waiting.delete(toolCallId);
            }
            // Outra aplicação pode responder "sim" sem ter mostrado o PIN: aqui não chega.
            const allowed = resolution === "allow-once" && (level === 2 || request.unlockedUntil > Date.now());
            record(call, level, resolution === "allow-once" && !allowed ? "confirm:no-pin" : `confirm:${resolution}`);
            if (!toolCallId) return;
            if (allowed) {
              if (level === 3) proven.add(idOf(runId, toolCallId));
              recordApproval(runId, toolCallId);
            } else if (resolution !== "allow-once" && resolution !== "deny") unanswered(runId, toolCallId);
          },
        },
      };
    },

    /** O mesmo, depois de acertar o que a chamada pede: um endereço errado não chega a gastar uma autorização. */
    async prepared(call: GateCall): Promise<GateResult | undefined> {
      // O que já se recusa por outra razão não precisa de mais nada.
      if (decide(call, rules, stopped()).outcome === "deny") return this.evaluate(call);
      const ready = await prepareCall(call.toolName, call.params, call.sessionKey);
      if (ready?.wrong !== undefined) {
        record(call, null, "deny", "Dados que não servem.");
        return { block: true, blockReason: ready.wrong };
      }
      const params = ready?.params;
      const result = this.evaluate(params ? { ...call, params } : call);
      return params && !result?.block ? { ...result, params } : result;
    },

    /** Corre depois da aprovação: o travão pode ter sido puxado durante a espera, e o nível 3 precisa do PIN. */
    recheck(call: GateCall): GateResult | undefined {
      const decision = decide(call, rules, stopped());
      if (decision.outcome === "deny") return block(decision.reason);
      if (decision.level !== 3) return undefined;
      return call.toolCallId && proven.delete(idOf(call.runId, call.toolCallId)) ? undefined
        : block("esta ação precisa do PIN, que só se digita na página do ASTRO.");
    },
  };
}

export type Gate = ReturnType<typeof createGate>;
