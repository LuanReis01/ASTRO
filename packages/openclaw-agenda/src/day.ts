import type { Due } from "@astro/openclaw-agents/bridge";
import type { Day } from "@astro/openclaw-google/bridge";
import type { Coming } from "./agenda.ts";
import { capital, dayOf, END, followIn, plain, START, WHEN, type DayAsked } from "./days.ts";

const MARKED = "(?: (?:marcad[oa]|agendad[oa]|na (?:minha )?agenda|no (?:meu )?calendario|de compromissos?))";
/** "O que eu tenho amanhã?": sem dia não se sabe o que quer. */
const HAVE = new RegExp(`^${START}(?:o )?que (?:e que )?(?:eu )?tenho${MARKED}?(?: (${WHEN}))${MARKED}?${END}$`);
/** "Qual é a minha agenda?": sem dia, é a de hoje. */
const SHOW = new RegExp(`^${START}(?:(?:qual|como) (?:e |esta )?|quais (?:sao )?|quais sao os |ve |mostra )?(?:(?:a )?minha agenda|(?:os )?meus compromissos)(?: (${WHEN}))?${END}$`);
const ANY = new RegExp(`^${START}(?:eu )?tenho (?:algum compromisso|alguma coisa|algo|compromissos?)${MARKED}?(?: (${WHEN}))${MARKED}?${END}$`);

/** O dia, se a mensagem só pergunta o que há nele. O resto é com o modelo. */
export function agendaAsk(message: string, zone: string, following: boolean, now = Date.now()): DayAsked | undefined {
  if (message.length > 80) return undefined;
  const said = plain(message);
  const found = HAVE.exec(said) ?? SHOW.exec(said) ?? ANY.exec(said);
  const when = found ? found[1] ?? "hoje" : following ? followIn(message) : undefined;
  return when === undefined ? undefined : dayOf(when, zone, now);
}

/** Vale a pena o modelo já levar o calendário, em vez de o pedir e responder à segunda? */
export const mayAskAgenda = (message: string): boolean =>
  / (?:agenda|compromissos?|calendario|reuni(?:ao|oes)|consultas?|marcad[oa]s?|livre|ocupad[oa]|disponivel|tenho (?:hoje|amanha)|(?:hoje|amanha) tenho|meu dia) /.test(` ${plain(message)} `);

const COUNT = ["", "uma coisa", "duas coisas", "três coisas", "quatro coisas", "cinco coisas", "seis coisas"];
const MOST = 6;
/** O título pode ter sido escrito por outra pessoa, e vai ser lido em voz alta: só texto, e curto. */
const clean = (text: string) => {
  const line = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ").replace(/[*_`#|\\<>[\]\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
  return line.length > 80 ? `${line.slice(0, 80).trim()}…` : line || "sem título";
};
const hour = (time: string) => {
  const [hours, minutes] = time.split(":") as [string, string];
  return `${Number(hours) === 1 ? "à" : "às"} ${Number(hours)}h${minutes === "00" ? "" : minutes}`;
};
const join = (parts: readonly string[], last: string) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${last} ${parts.at(-1)}`);

/** O que há num dia, dito como se fala. `time` são as horas de agora, "HH:MM", e só contam para hoje. */
export function dayReply({ name, ahead }: DayAsked, reminders: readonly Coming[], calendar: Day | undefined, due: Due | undefined, time: string): string {
  const events = (calendar?.events ?? []).flatMap((event, i) => (event.declined ? [] : [{ at: calendar!.starts?.[i], title: event.title }]));
  const all = [...events, ...reminders.map(({ at, content }) => ({ at, title: content }))].sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const left = ahead === 0 ? all.filter(({ at }) => at === undefined || at >= time) : all;
  const tasks = ahead === 0 ? due?.tasks ?? [] : [];
  const more = tasks.length + (due?.more ?? 0);
  const work = tasks.length === 0 ? "" : more === 1 ? ` E uma tarefa com prazo: ${clean(tasks[0]!.title)}.`
    : more <= 3 && more === tasks.length ? ` E ${more} tarefas com prazo: ${join(tasks.map(({ title }) => clean(title)), "e")}.` : ` E ${more} tarefas com prazo.`;
  if (left.length === 0) return `Você não tem ${all.length ? "mais nada" : "nada"} marcado para ${name.replace(/^n([oa]) /, "")}.${work}`;
  const shown = left.slice(0, MOST).map(({ at, title }) => `${at === undefined ? "o dia todo" : hour(at)}, ${clean(title)}`);
  const count = left.length > MOST ? `${left.length} coisas` : COUNT[left.length]!;
  return `${capital(name)} o senhor ${ahead === 0 && all.length > left.length ? "ainda " : ""}tem ${count}: ${shown.join("; ")}${left.length > MOST ? `; e mais ${left.length - MOST}` : ""}.${work}`;
}
