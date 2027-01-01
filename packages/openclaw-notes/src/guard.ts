import { ask, isFromOwner, ownerAsked, recordApproval, type ApprovalRequest } from "@astro/policy";
import { CHANGES, NOTES } from "./tool.ts";
import type { Vault } from "./vault.ts";

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly senderIsOwner?: boolean | undefined;
}
export interface GuardResult { block?: boolean; blockReason?: string; requireApproval?: ApprovalRequest }

const MOST_RUNS = 50;
const TITLES: Readonly<Record<string, string>> = {
  create: "ASTRO: criar esta nota?", append: "ASTRO: acrescentar isto à nota?", edit: "ASTRO: mudar esta nota?", move: "ASTRO: mudar o nome desta nota?", restore: "ASTRO: recuperar esta nota?",
};
interface Run { /** A conversa não leu mais nada de fora além das notas em `read`. */ alone: boolean; readonly read: Set<string> }

/**
 * Uma nota pode ter um texto copiado de uma página, com ordens escondidas. Depois de ler conteúdo externo, mudar o cofre
 * pergunta-se, a não ser que a pessoa o tenha pedido por palavras suas. Ler uma só nota e mudar essa mesma nota passa: quem
 * lá escreveu a ordem já a podia ter mudado, e dali nada sai. Uma nota nunca consegue mudar outra.
 */
export function createGuard(vault: Pick<Vault, "find">, isExposed: (sessionId: string) => Promise<boolean>) {
  const runs = new Map<string, Run>();
  const pathOf = async (note: unknown) => typeof note === "string" ? (await vault.find(note)).path : undefined;
  return async (call: GuardCall): Promise<GuardResult | undefined> => {
    const { toolName, params, runId, toolCallId, sessionId } = call;
    let run = runId === undefined ? undefined : runs.get(runId);
    if (toolName !== NOTES) {
      if (run) run.alone = false; else if (runId !== undefined) keep(runId, { alone: false, read: new Set() });
      return undefined;
    }
    const exposed = sessionId === undefined || await isExposed(sessionId);
    if (!run && runId !== undefined) keep(runId, run = { alone: !exposed, read: new Set() });
    const action = String(params["action"]);
    if (action === "read") {
      const path = await pathOf(params["note"]);
      if (path !== undefined) run?.read.add(path);
      return undefined;
    }
    if (!(CHANGES as readonly string[]).includes(action)) {
      // O que se procura traz linhas de várias notas.
      if (run) run.alone = false;
      return undefined;
    }
    if (toolCallId === undefined || !isFromOwner(call)) return { block: true, blockReason: "ASTRO: só um pedido do próprio usuário pode mudar as notas." };
    // Apagar é sempre perguntado, pela política.
    if (action === "remove") return undefined;
    const texts = [params["text"], params["new_text"], params["new_name"]].filter((one) => typeof one === "string" && one !== "");
    const free = !exposed
      || ownerAsked({ sessionId, runId, texts, ...(action !== "create" && { about: params["note"] }) })
      || run?.alone === true && (action === "append" || action === "edit") && run.read.size === 1 && run.read.has(await pathOf(params["note"]) ?? "");
    if (free) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    return ask({ title: TITLES[action]!, params, runId, toolCallId });
  };

  function keep(runId: string, run: Run): void {
    runs.set(runId, run);
    if (runs.size > MOST_RUNS) runs.delete(runs.keys().next().value!);
  }
}
