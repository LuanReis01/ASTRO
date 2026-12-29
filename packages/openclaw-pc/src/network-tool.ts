import { ask, consumeApproval, isFromOwner, keepUndo, recordApproval, type ApprovalRequest } from "@astro/policy";
import { PcOff, type Hub } from "./hub.ts";
import { clean, look, type Network } from "./network.ts";
import type { Session } from "./tools.ts";

export const NETWORK = "astro_network";

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly senderIsOwner?: boolean | undefined;
}
export interface GuardResult { block?: boolean; blockReason?: string; requireApproval?: ApprovalRequest }

const silences = (params: Readonly<Record<string, unknown>>) => params["action"] === "alerts" && params["alerts"] !== true;

/** O nome de um aparelho é escrito por quem o fez: não pode servir para calar o aviso de que ele apareceu. */
export function createGuard(isExposed: (sessionId: string) => Promise<boolean>) {
  return async ({ toolName, params, toolCallId, runId, sessionId, senderIsOwner }: GuardCall): Promise<GuardResult | undefined> => {
    if (toolName !== NETWORK || !silences(params)) return undefined;
    if (toolCallId === undefined || !isFromOwner({ senderIsOwner, runId, toolCallId })) return { block: true, blockReason: "ASTRO: só um pedido do próprio usuário pode mudar isto." };
    if (sessionId !== undefined && !(await isExposed(sessionId))) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    return ask({ title: "ASTRO: parar de avisar de aparelhos novos na rede?", params, runId, toolCallId });
  };
}

export function createNetworkTool(hub: Hub, network: Network, session: Session, everyMs?: number) {
  return {
    name: NETWORK,
    label: "Rede de casa",
    description: "Os aparelhos ligados à rede de casa, vistos pelo PC. list: quem respondeu agora e quem já se conhece mas não respondeu. "
      + "says e model são o que o aparelho diz de si, hidden_maker é um aparelho que esconde o fabricante, em geral um celular. "
      + "name: dá a um aparelho o nome que a pessoa disser. alerts: liga ou desliga o aviso de aparelho novo. internet, em list: se o router está ligado à internet e desde quando. "
      + "Não desliga nem bloqueia aparelhos, e não muda o router.",
    parameters: {
      type: "object", additionalProperties: false, required: ["action"],
      properties: {
        action: { type: "string", enum: ["list", "name", "alerts"] },
        device: { type: "integer", minimum: 1, description: "Em name: o número do aparelho em list" },
        name: { type: "string", maxLength: 40, description: "Em name: TV da sala, celular da Ana" },
        alerts: { type: "boolean" },
      },
    },
    catalogMode: "direct-only" as const,
    async execute(toolCallId: string, params: unknown) {
      session.assertCurrent();
      const { action, device, name, alerts } = (params ?? {}) as Record<string, unknown>;
      const reply = (details: object) => ({ content: [{ type: "text" as const, text: JSON.stringify(details) }], details: {} });
      if (action === "alerts") {
        if (typeof alerts !== "boolean") throw new Error("Diga em alerts se é para ligar ou desligar.");
        if (!alerts && !consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização da pessoa para isto.");
        const before = network.alerts;
        network.setAlerts(alerts);
        if (before !== alerts) keepUndo({ kind: "pc", runId: session.runId, what: `${alerts ? "ligar" : "desligar"} o aviso de aparelhos novos na rede`, undo: async () => { network.setAlerts(before); } });
        return reply({ alerts });
      }
      if (action === "name") {
        const wanted = clean(name);
        if (typeof device !== "number" || !wanted) throw new Error("Diga o número do aparelho e o nome.");
        const before = network.rename(device, wanted);
        keepUndo({ kind: "pc", runId: session.runId, free: true, what: `chamar ${wanted} a um aparelho da rede`, undo: async () => { network.rename(device, before); } });
        return reply({ device, name: wanted });
      }
      if (action !== "list") throw new Error("Essa ação não existe.");
      let note: string | undefined;
      try {
        const answer = await look(hub, everyMs) as { home?: boolean } | undefined;
        if (answer?.home === false) note = "O PC não está na rede de casa agora.";
        else if (!network.learn(answer)) note = "O PC não conseguiu ver a rede agora.";
      } catch (error) {
        if (!(error instanceof PcOff)) throw error;
        note = "O PC está desligado, e só por ele vejo a rede.";
      }
      if (note && !network.lookedAt) throw new Error(`${note} Ainda não vi a rede nenhuma vez.`);
      const { online, away, outside } = network.list();
      if (outside) await session.expose();
      return reply({ ...(note && { note: `${note} Isto é da última vez que a vi.` }), looked_at: network.lookedAt!.toISOString(), online_count: online.length, online, not_answering: away, ...(network.internet && { internet: network.internet }), alerts: network.alerts });
    },
  };
}
