/** Limite do Gateway para a descrição de um pedido de aprovação. */
const DESCRIPTION_MAX = 512;
const TRUNCATED = " [CORTADO: não aprovar sem ver o resto]";

export interface ApprovalRequest {
  title: string;
  description: string;
  /** `critical` é o nível 3: a página pede o PIN. */
  severity: "warning" | "critical";
  allowedDecisions: Array<"allow-once" | "deny">;
  timeoutMs: number;
  /** O que o modelo lê se ninguém responder a tempo. */
  timeoutReason: string;
  onResolution: (decision: string) => void;
}

/** Os parâmetros por inteiro, sem caracteres invisíveis que possam enganar quem aprova. */
export const describeAll = (params: Readonly<Record<string, unknown>>): string =>
  JSON.stringify(params).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "\u{FFFD}");

/** O mesmo, dentro do que o Gateway aceita. */
export function describe(params: Readonly<Record<string, unknown>>): string {
  const text = describeAll(params);
  if (text.length <= DESCRIPTION_MAX) return text;
  return text.slice(0, DESCRIPTION_MAX - TRUNCATED.length) + TRUNCATED;
}

/**
 * Prova de que uma chamada foi aprovada. Cada plugin leva a sua cópia deste módulo,
 * por isso o conjunto fica no processo e não no módulo.
 */
interface Shared {
  readonly approvals: Set<string>;
  /** Chamadas que o dono autorizou mais tarde, na lista "Por autorizar". */
  readonly granted: Set<string>;
  unanswered?: (runId: string | undefined, toolCallId: string) => void;
}
const KEY = Symbol.for("astro.policy.approvals");
const holder = globalThis as { [KEY]?: Shared };
const shared: Shared = (holder[KEY] ??= { approvals: new Set(), granted: new Set() });

const id = (runId: string | undefined, toolCallId: string) => `${runId ?? ""}\n${toolCallId}`;

export function recordApproval(runId: string | undefined, toolCallId: string): void {
  shared.approvals.add(id(runId, toolCallId));
}

/** Verdadeiro uma só vez por aprovação. */
export function consumeApproval(runId: string | undefined, toolCallId: string): boolean {
  return shared.approvals.delete(id(runId, toolCallId));
}

export const UNANSWERED = "Ninguém respondeu a tempo. O pedido ficou guardado na lista “Por autorizar” da página, por 7 dias. "
  + "Não o repita: diga ao usuário que ele pode autorizar por lá.";

/** O plugin da política diz aqui o que fazer com um pedido a que ninguém respondeu. */
export function onUnanswered(keep: NonNullable<Shared["unanswered"]>): void { shared.unanswered = keep; }

/** O dono já autorizou esta chamada: não se volta a perguntar. */
export function grant(runId: string | undefined, toolCallId: string): void {
  shared.granted.add(id(runId, toolCallId));
  recordApproval(runId, toolCallId);
}

interface Origin { readonly senderIsOwner?: boolean | undefined; readonly runId?: string | undefined; readonly toolCallId?: string | undefined }
/**
 * O pedido é do dono: escreveu-o ele, ou autorizou-o ele na lista "Por autorizar". Nesse caso a chamada parte da
 * página dele, e o OpenClaw não diz aos hooks quem a fez.
 */
export const isFromOwner = ({ senderIsOwner, runId, toolCallId }: Origin): boolean =>
  senderIsOwner === true || (toolCallId !== undefined && shared.granted.has(id(runId, toolCallId)));

export interface Asked {
  readonly title: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly runId: string | undefined;
  readonly toolCallId: string;
}

/** Pede a aprovação do dono para uma chamada que a política deixa passar. Nada, se ele já a deu. */
export function ask({ title, params, runId, toolCallId }: Asked): { requireApproval: ApprovalRequest } | undefined {
  if (shared.granted.delete(id(runId, toolCallId))) return undefined;
  return {
    requireApproval: {
      title, description: describe(params), severity: "warning", allowedDecisions: ["allow-once", "deny"], timeoutMs: 600_000,
      timeoutReason: UNANSWERED,
      onResolution: (decision) => {
        if (decision === "allow-once") recordApproval(runId, toolCallId);
        else if (decision !== "deny") shared.unanswered?.(runId, toolCallId);
      },
    },
  };
}
