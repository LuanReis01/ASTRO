import { consumeApproval, keepUndo } from "@astro/policy";
import type { Agenda, Entry, Repeat } from "./agenda.ts";
import { rhythm, when } from "./words.ts";

export const TOOLS = ["astro_agenda_create", "astro_agenda_list", "astro_agenda_cancel"];

export interface ToolSession {
  readonly sessionKey: string;
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
}

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const REPEATS: Readonly<Record<string, { repeat: Repeat; days?: number[] }>> = {
  none: { repeat: "once" },
  daily: { repeat: "weekly", days: [1, 2, 3, 4, 5, 6, 7] },
  weekdays: { repeat: "weekly", days: [1, 2, 3, 4, 5] },
  weekly: { repeat: "weekly" },
  monthly: { repeat: "monthly" },
  yearly: { repeat: "yearly" },
};

const text = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const object = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: "object", additionalProperties: false, properties, required });

/** Hora local escolhida pelo modelo: daqui a tantos minutos, ou uma data, uma hora, ou as duas. */
function momentOf({ date, time, in_minutes }: Record<string, unknown>): string | { inMinutes: number } {
  if (typeof in_minutes === "number") {
    if (date !== undefined || time !== undefined) throw new Error("Use in_minutes ou date e time, não os dois.");
    if (!(in_minutes > 0)) throw new Error("in_minutes tem de ser maior que zero.");
    return { inMinutes: in_minutes };
  }
  if (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) throw new Error("time tem de ser HH:MM.");
  if (date === undefined) {
    if (time === undefined) throw new Error("Falta quando: in_minutes, ou date e time.");
    return String(time);
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? new Date(`${date}T00:00Z`) : undefined;
  // O JavaScript aceita 30 de fevereiro e passa a março.
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) throw new Error("date não é uma data válida (AAAA-MM-DD).");
  return `${date}T${time ?? "09:00"}`;
}

const plain = (said: string) => said.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const TELL = "diz|diga|dizer|conta|conte|contar|fala|fale|falar|mostra|mostre|resume|resuma|resumir|le|leia|informa|informe";
/** "Todo dia às oito me diz a previsão": quem tem de a ir ver é o ASTRO. "Me diz para tomar o remédio" é só um aviso. */
const TELLS = new RegExp(`\\b(?:me (?:${TELL})|(?:${TELL}) me)\\b(?! (?:para|pra|que)\\b)`);
const REMINDS = /\b(?:lembr|avis|alarme|despert|acord)/;
export const asksTask = (said: string): boolean => TELLS.test(plain(said)) && !REMINDS.test(plain(said));

export function createTools(agenda: Agenda, zone: string, session: ToolSession) {
  const present = (entry: Entry) => ({
    id: entry.id, kind: entry.kind, content: entry.content, next: entry.nextAt && when(entry.nextAt, zone), repeat: rhythm(entry),
  });
  const authorize = (toolCallId: string) => {
    if (!consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização do usuário para mexer na agenda.");
  };

  const tool = (
    name: string, label: string, description: string, parameters: object,
    run: (params: Record<string, unknown>, toolCallId: string) => Promise<unknown>,
  ) => ({
    name, label, description, parameters,
    catalogMode: "direct-only" as const,
    async execute(toolCallId: string, params: unknown) {
      session.assertCurrent();
      const details = await run(params as Record<string, unknown>, toolCallId);
      return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
    },
  });

  return [
    tool("astro_agenda_create", "Marcar na agenda",
      "Marca um lembrete ou uma tarefa para mais tarde. O aviso chega sozinho à hora marcada. "
        + "Confirme ao usuário a data e a hora devolvidas em next.",
      object({
        kind: text("reminder: só avisar. task: você mesmo faz algo na hora e entrega o resultado, como em \"todo dia às oito me diz a previsão\"", { enum: ["reminder", "task"] }),
        content: text("Num lembrete, o que lembrar, curto (\"Ligar para a mãe\"). Numa tarefa, o pedido completo, que se entenda sem esta conversa"),
        in_minutes: { type: "number", description: "Para \"daqui a...\". Não use junto com date e time" },
        date: text("AAAA-MM-DD. Omita se só disse a hora: fica a próxima vez que forem essas horas"),
        time: text("HH:MM, hora local. Sem hora, fica 09:00"),
        repeat: text("Omita se é uma vez só", { enum: Object.keys(REPEATS) }),
        days: { type: "array", items: { type: "string", enum: WEEK }, description: "Só com repeat weekly: os dias da semana" },
      }, ["kind", "content"]),
      async (params, toolCallId) => {
        authorize(toolCallId);
        const rule = REPEATS[String(params["repeat"] ?? "none")];
        if (!rule) throw new Error("repeat desconhecido.");
        const days = Array.isArray(params["days"]) ? params["days"].map((day) => WEEK.indexOf(String(day)) + 1).filter(Boolean) : [];
        const entry = await agenda.create({
          kind: params["kind"] === "task" ? "task" : "reminder",
          // O modelo repete às vezes o tipo no princípio do texto, e a pessoa ouvia "reminder: ligar ao Rui".
          content: String(params["content"]).replace(/^\s*(?:reminder|task)\s*:\s*(?=\S)/i, ""),
          at: momentOf(params),
          repeat: rule.repeat,
          days: rule.days ?? [...new Set(days)],
          sessionKey: session.sessionKey,
        });
        keepUndo({
          kind: "agenda", runId: session.runId, what: `marcar na agenda "${entry.content}"`,
          undo: async () => { if (!(await agenda.cancel(entry.id))) throw new Error("já não estava marcado."); },
        });
        return { created: present(entry) };
      }),

    tool("astro_agenda_list", "Ver a agenda",
      "Lista os lembretes e as tarefas que ainda vão acontecer.",
      object({}, []),
      async () => ({ upcoming: (await agenda.upcoming()).map(present) })),

    tool("astro_agenda_cancel", "Cancelar na agenda",
      "Cancela um lembrete ou uma tarefa. Para mudar a hora, cancele e marque de novo.",
      object({ id: text("id devolvido por astro_agenda_list"), content: text("O texto da entrada, para confirmar que é a certa") }, ["id", "content"]),
      async ({ id, content }, toolCallId) => {
        authorize(toolCallId);
        const entry = await agenda.get(String(id));
        if (!entry || entry.content !== content) throw new Error("O texto não corresponde a essa entrada. Consulte a agenda de novo.");
        const cancelled = await agenda.cancel(entry.id);
        if (cancelled) {
          keepUndo({
            kind: "agenda", runId: session.runId, what: `cancelar na agenda "${entry.content}"`,
            undo: async () => { if (!(await agenda.restore(entry.id))) throw new Error("a hora já passou."); },
          });
        }
        return { cancelled };
      }),
  ];
}
