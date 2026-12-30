import { ask, consumeApproval, lastDone, ownerAsked, recordApproval, undoAll, UNDO_KINDS, type Done, type UndoKind } from "@astro/policy";
import type { GuardResult } from "./guard.ts";

export const UNDO = "astro_undo";
/** Pedidos à espera de autorização. */
const MOST_WAITING = 50;

interface Session {
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
}

/** "Desfaz isso": repõe o que o ASTRO mudou na última resposta. Cada plugin diz como se desfaz o que é seu. */
export class Undo {
  /** O que cada chamada vai desfazer. Fixa-se antes de perguntar: o que se autoriza é o que se desfaz. */
  readonly #chosen = new Map<string, readonly Done[]>();
  readonly #isExposed: (sessionId: string) => Promise<boolean>;
  constructor(isExposed: (sessionId: string) => Promise<boolean>) { this.#isExposed = isExposed; }

  async before({ toolCallId, runId, sessionId }: { toolCallId: string; runId: string | undefined; sessionId: string | undefined }): Promise<GuardResult | undefined> {
    const actions = lastDone();
    this.#chosen.set(toolCallId, actions);
    if (this.#chosen.size > MOST_WAITING) this.#chosen.delete(this.#chosen.keys().next().value!);
    // Uma página lida podia mandar desfazer, e sem a base de dados não se sabe se a houve. Numa lâmpada ou no volume não faz mal, e o resto pergunta-se.
    const free = actions.every((action) => action.free || !action.undo);
    if (free || ownerAsked({ sessionId, runId, texts: [] }) || (sessionId !== undefined && !(await this.#isExposed(sessionId).catch(() => true)))) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    const asked = ask({ title: "ASTRO: desfazer isto?", params: { desfazer: actions.filter(({ undo }) => undo).map(({ what }) => what) }, runId, toolCallId });
    if (!asked) return undefined;
    return {
      requireApproval: {
        ...asked.requireApproval,
        // Não fica para mais tarde: nessa altura, "isso" já era outra coisa.
        timeoutReason: "Ninguém respondeu a tempo, e não se desfez nada.",
        onResolution: (decision) => { if (decision === "allow-once") recordApproval(runId, toolCallId); },
      },
    };
  }

  tool({ runId, assertCurrent }: Session) {
    const chosen = this.#chosen;
    return {
      name: UNDO, label: "Desfazer", catalogMode: "direct-only" as const,
      description: "Repõe como estava tudo o que a sua última ação mudou, até uma hora depois: aparelhos da casa, volume, janelas e arquivos movidos no PC, agenda, compromissos do calendário, lista de tarefas, vigias, temas de notícias, documentos feitos e o que guardou na memória. "
        + "Use quando a pessoa disser \"desfaz isso\" ou \"volta como estava\".",
      parameters: {
        type: "object", additionalProperties: false, required: ["what"],
        properties: { what: { type: "string", enum: [...UNDO_KINDS], description: "Onde foi a ação a desfazer. agenda: lembretes. calendar: compromissos. Se foi em outro lugar, como um e-mail, não dá: diga isso" } },
      },
      async execute(toolCallId: string, params: unknown) {
        assertCurrent();
        const actions = chosen.get(toolCallId);
        chosen.delete(toolCallId);
        if (!consumeApproval(runId, toolCallId)) throw new Error("Falta a autorização da pessoa para desfazer.");
        if (!actions?.length) throw new Error("Não fiz nada na última hora que dê para desfazer.");
        const { what } = (params ?? {}) as { what?: UndoKind };
        if (!actions.some(({ kind }) => kind === what)) {
          throw new Error(`A última coisa que mudei foi outra: ${actions.map((one) => one.what).join("; ")}. Se é isso que a pessoa quer desfazer, peça de novo com what: ${actions[0]!.kind}. Senão, diga que não dá.`);
        }
        if (!actions.some(({ undo }) => undo)) throw new Error(`Isso não se desfaz. ${actions.map((one) => `${one.what}: ${one.why ?? "não há como."}`).join(" ")}`);
        const { undone, failed, kept } = await undoAll(actions);
        const details = { undone, ...(failed.length && { failed }), ...(kept.length && { cannot_undo: kept }) };
        return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
      },
    };
  }
}
