import { isTalk } from "@astro/policy";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";

type Runtime = OpenClawPluginApi["runtime"];
export interface Posting {
  readonly system: Pick<Runtime["system"], "captureSessionGeneration" | "postSessionNotice">;
  readonly agent: { readonly session: Pick<Runtime["agent"]["session"], "listSessionEntriesAsync"> };
}

/** As outras conversas em que a pessoa falou, da mais recente para a mais antiga. */
async function otherTalks({ agent }: Posting, agentId: string, sessionKey: string): Promise<string[]> {
  const entries = await agent.session.listSessionEntriesAsync({ agentId });
  return entries
    .filter(({ sessionKey: key, entry }) => key !== sessionKey && isTalk(key) && entry.lastInteractionAt !== undefined
      && !entry.archivedAt && !entry.incognito && !entry.pluginOwnerId && !entry.spawnedBy)
    .sort((a, b) => b.entry.lastInteractionAt! - a.entry.lastInteractionAt!)
    .map(({ sessionKey: key }) => key);
}

/**
 * Escreve um aviso na conversa. Se ela foi apagada, escreve na mais recente que exista.
 * Devolve onde ficou, ou nada se não há conversa nenhuma.
 */
export async function postNotice(runtime: Posting, sessionKey: string, notice: { readonly type: string; readonly text: string }, idempotencyKey: string): Promise<string | undefined> {
  const agentId = sessionKey.split(":")[1] ?? "main";
  async function write(key: string): Promise<boolean> {
    const generation = await runtime.system.captureSessionGeneration({ agentId, sessionKey: key });
    if (!generation) return false;
    const result = await runtime.system.postSessionNotice({ generation, notice: { ...notice, data: {} }, idempotencyKey });
    if (result.status === "failed") throw new Error(String(result.error));
    return result.status === "posted";
  }
  if (await write(sessionKey)) return sessionKey;
  for (const key of await otherTalks(runtime, agentId, sessionKey)) if (await write(key)) return key;
  return undefined;
}
