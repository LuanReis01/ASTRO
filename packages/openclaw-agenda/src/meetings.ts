import { askDay } from "@astro/openclaw-google/bridge";

/** Um compromisso para o quadro da página. Outra pessoa pode ter escrito o título: só se mostra como texto. */
export interface Meeting {
  readonly title: string;
  readonly date: string;
  /** "HH:MM". Nada, se é o dia todo ou se começou antes desse dia. */
  readonly time: string | null;
  readonly allDay: boolean;
  readonly location: string | null;
}

/** A página pergunta de 15 em 15 segundos, e o Google não precisa de ouvir todas. */
const FRESH_MS = 2 * 60_000;

/** O Google Calendar de hoje e de amanhã, só para ler. Nada, se a conta não estiver ligada. */
export function createMeetings(zone: string, read: typeof askDay = askDay): (now?: Date) => Promise<readonly Meeting[] | undefined> {
  let last: { readonly date: string; readonly at: number; readonly found: Promise<readonly Meeting[] | undefined> } | undefined;
  const dateOf = (now: Date, ahead: number) => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, dateStyle: "short" }).format(now);
    return new Date(Date.parse(`${today}T12:00:00Z`) + ahead * 86_400_000).toISOString().slice(0, 10);
  };
  const find = async (dates: readonly string[]) => {
    const days = await Promise.all(dates.map((date) => read(date)));
    if (days.every((day) => day === undefined)) return undefined;
    const seen = new Set<string>();
    return days.flatMap((day, ahead) => (day?.events ?? []).flatMap((event, place): Meeting[] => {
      const time = day!.starts?.[place] ?? null;
      // O que dura vários dias só aparece uma vez.
      const key = `${event.title}\n${event.when}`;
      if (event.declined || (time === null && seen.has(key))) return [];
      seen.add(key);
      return [{ title: event.title, date: dates[ahead]!, time, allDay: event.when.endsWith("o dia todo"), location: event.location ?? null }];
    }));
  };
  return (now = new Date()) => {
    const dates = [0, 1].map((ahead) => dateOf(now, ahead));
    if (!last || last.date !== dates[0] || now.getTime() - last.at >= FRESH_MS) last = { date: dates[0]!, at: now.getTime(), found: find(dates) };
    return last.found;
  };
}
