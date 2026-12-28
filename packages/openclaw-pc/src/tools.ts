import { consumeApproval } from "@astro/policy";
import { PcOff, type Hub } from "./hub.ts";

export const TOOL = "astro_pc";

interface Spec {
  /** Os parâmetros que a ação leva. Os outros são recusados, para a pessoa não autorizar uma coisa e acontecer outra. */
  readonly needs: readonly string[];
  readonly takes?: readonly string[];
  /** Níveis 2 e 3: a política pede a autorização, e aqui exige-se a prova dela. */
  readonly approved?: true;
  /** Traz texto que a pessoa pode não ter escrito, como o nome ou o conteúdo de um ficheiro. */
  readonly outside?: true;
  readonly timeoutMs?: number;
}

export const ACTIONS: Readonly<Record<string, Spec>> = {
  status: { needs: [] },
  list: { needs: [], takes: ["path", "search"], outside: true, timeoutMs: 30_000 },
  read: { needs: ["path"], outside: true },
  open: { needs: ["target"] },
  close: { needs: ["target"] },
  sound: { needs: [], takes: ["volume", "media"] },
  window: { needs: ["place"], takes: ["target", "monitor"] },
  app_volume: { needs: ["target", "volume"] },
  lock: { needs: [] },
  write: { needs: ["path", "content"], approved: true },
  move: { needs: ["path", "to"], approved: true },
  run: { needs: ["target"], approved: true, outside: true, timeoutMs: 130_000 },
  suspend: { needs: [], approved: true },
  restart: { needs: [], approved: true },
  shutdown: { needs: [], approved: true },
  recycle: { needs: ["path"], approved: true },
};

export interface Session {
  readonly runId?: string | undefined;
  readonly assertCurrent: () => void;
  /** Regista que a conversa leu conteúdo de fora. */
  readonly expose: () => Promise<void>;
}

const text = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });

export function check(params: Readonly<Record<string, unknown>>): { action: string; spec: Spec; rest: Record<string, unknown> } {
  const { action, ...rest } = params;
  if (typeof action !== "string" || !Object.hasOwn(ACTIONS, action)) throw new Error("Essa ação não existe.");
  const spec = ACTIONS[action]!;
  const missing = spec.needs.filter((name) => rest[name] === undefined || rest[name] === "");
  if (missing.length) throw new Error(`Falta ${missing.join(" e ")} para ${action}.`);
  const extra = Object.keys(rest).filter((name) => !spec.needs.includes(name) && !spec.takes?.includes(name));
  if (extra.length) throw new Error(`${action} não usa ${extra.join(" nem ")}.`);
  if (action === "sound" && rest["volume"] === undefined && rest["media"] === undefined) throw new Error("Diga volume ou media.");
  if (rest["monitor"] !== undefined && rest["place"] !== "monitor") throw new Error("O número do monitor só vai com place: monitor.");
  return { action, spec, rest };
}

export function createTool(hub: Hub, session: Session) {
  return {
    name: TOOL,
    label: "Agir no PC",
    description: "Faz coisas no PC da pessoa, só quando ela pede. status: se está ligado, e as pastas, aplicações, sites e tarefas autorizadas. "
      + "list: conteúdo de uma pasta, ou procura por nome com search. read: lê um ficheiro de texto. open: abre uma aplicação, um site da lista ou um ficheiro. close: fecha uma aplicação. "
      + "sound: volume geral e música. app_volume: volume de uma só aplicação. "
      + "window: muda a janela de uma aplicação, ou a que está à frente, sem target. left e right: metade do ecrã. front: traz para a frente. monitor: passa para outro monitor. lock: bloqueia. write: cria um ficheiro de texto novo. move: move ou muda o nome. run: corre uma tarefa da lista. suspend, restart, shutdown. recycle: manda para a Reciclagem. "
      + "Não clica, não escreve nas aplicações e não corre comandos.",
    parameters: {
      type: "object", additionalProperties: false, required: ["action"],
      properties: {
        action: { type: "string", enum: Object.keys(ACTIONS) },
        path: text("Começa pelo nome da pasta autorizada: Documentos/Contas/luz.txt", { maxLength: 400 }),
        to: text("Em move: o caminho novo, completo, com o nome do ficheiro", { maxLength: 400 }),
        search: text("Em list: parte do nome a procurar, também nas subpastas", { maxLength: 100 }),
        target: text("Aplicação, site ou tarefa, pelo nome de status; em open, também o caminho de um ficheiro ou pasta", { maxLength: 400 }),
        content: text("Em write: o texto completo", { maxLength: 100_000 }),
        volume: { type: "integer", minimum: 0, maximum: 100 },
        place: { type: "string", enum: ["minimize", "maximize", "restore", "left", "right", "front", "monitor"] },
        monitor: { type: "integer", minimum: 1, maximum: 16, description: "Com place: monitor. 1 é o principal; sem número, o seguinte" },
        media: { type: "string", enum: ["play_pause", "next", "previous"] },
      },
    },
    catalogMode: "direct-only" as const,
    async execute(toolCallId: string, params: unknown, signal?: AbortSignal) {
      session.assertCurrent();
      const { action, spec, rest } = check((params ?? {}) as Record<string, unknown>);
      if (spec.approved && !consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização da pessoa para isto.");
      // Antes de ler: se não se conseguir registar, não se lê.
      if (spec.outside) await session.expose();
      let details: unknown;
      try {
        details = await hub.call(action, rest, spec.timeoutMs ?? 20_000, signal);
      } catch (error) {
        if (action !== "status" || !(error instanceof PcOff)) throw error;
        details = { on: false, last_seen: hub.lastSeen?.toISOString() ?? null };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(details ?? { done: true }) }], details: {} };
    },
  };
}
