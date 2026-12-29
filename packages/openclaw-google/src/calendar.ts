import type { Account } from "./account.ts";
import { addDays, at, clock, day, daysBetween, instantOf, today } from "./time.ts";

const MAX_DAYS = 62;
const MAX_EVENTS = 60;

interface Moment { readonly date?: string; readonly dateTime?: string }
interface Person { readonly email?: string; readonly displayName?: string; readonly self?: boolean; readonly resource?: boolean; readonly responseStatus?: string }
interface Entry {
  readonly id: string;
  readonly status?: string;
  readonly summary?: string;
  readonly location?: string;
  readonly description?: string;
  readonly htmlLink?: string;
  readonly eventType?: string;
  readonly guestsCanModify?: boolean;
  readonly start: Moment;
  readonly end: Moment;
  readonly creator?: Person;
  readonly organizer?: Person;
  readonly attendees?: readonly Person[];
}
interface CalendarEntry { readonly id: string; readonly summary?: string; readonly summaryOverride?: string; readonly primary?: boolean; readonly selected?: boolean }

export interface Event {
  readonly title: string;
  readonly when: string;
  readonly calendar?: string | undefined;
  readonly location?: string | undefined;
  readonly notes?: string | undefined;
  /** Quem marcou, se não foi o dono da conta. */
  readonly from?: string | undefined;
  readonly declined?: true | undefined;
}

/** Um compromisso com hora que está quase a começar. */
export interface Soon {
  readonly id: string;
  readonly title: string;
  readonly start: Date;
  readonly location?: string | undefined;
  readonly notes?: string | undefined;
  /** Os outros convidados. */
  readonly people: ReadonlyArray<{ readonly name: string; readonly email: string }>;
}

export interface Listing {
  readonly events: readonly Event[];
  readonly external: boolean;
  readonly more: boolean;
  /** A hora de cada um, se começa no primeiro dia. */
  readonly starts: ReadonlyArray<string | undefined>;
}

/** Só não é de fora o que o próprio dono marcou e mais ninguém pode mudar. */
const isOwn = (entry: Entry) =>
  entry.creator?.self === true && entry.organizer?.self === true && entry.guestsCanModify !== true && entry.eventType !== "fromGmail";

const cut = (text: string | undefined, max: number) => (text && text.length > max ? `${text.slice(0, max)}…` : text || undefined);
const sortKey = ({ start }: Entry, zone: string) => (start.dateTime ? Date.parse(start.dateTime) : instantOf(start.date!, "00:00", zone).getTime());

export function span(start: Moment, end: Moment, zone: string): string {
  if (start.date && end.date) {
    // O Google diz o dia a seguir ao último.
    const last = addDays(end.date, -1);
    return last > start.date ? `${day(start.date)} a ${day(last)}, o dia todo` : `${day(start.date)}, o dia todo`;
  }
  const [from, to] = [new Date(start.dateTime!), new Date(end.dateTime!)];
  return today(zone, from) === today(zone, to) ? `${at(from, zone)} às ${clock(to, zone)}` : `${at(from, zone)} até ${at(to, zone)}`;
}

export interface NewEvent {
  readonly title: string;
  readonly date: string;
  /** Sem hora, é o dia todo. */
  readonly time?: string | undefined;
  readonly minutes?: number | undefined;
  readonly location?: string | undefined;
  readonly notes?: string | undefined;
}

export class Calendar {
  readonly #account: Account;
  readonly #zone: string;
  constructor(account: Account, zone: string) { this.#account = account; this.#zone = zone; }

  /** De um dia ao outro, os dois incluídos. */
  async list(from: string, to: string, query?: string, signal?: AbortSignal): Promise<Listing> {
    const days = daysBetween(addDays(from, 0), addDays(to, 0));
    if (days < 0) throw new Error("O último dia vem antes do primeiro.");
    if (days >= MAX_DAYS) throw new Error(`Procure no máximo ${MAX_DAYS} dias de cada vez.`);
    const base = this.#account.hosts.calendar;
    const { items: calendars = [] } = await this.#account.get<{ items?: CalendarEntry[] }>(`${base}/users/me/calendarList`, { maxResults: 100 }, signal);
    // Os que ele vê no Google Calendar.
    const visible = calendars.filter((calendar) => calendar.primary || calendar.selected);
    const pages = await Promise.all(visible.map(async (calendar) => {
      const page = await this.#account.get<{ items?: Entry[]; nextPageToken?: string }>(`${base}/calendars/${encodeURIComponent(calendar.id)}/events`, {
        timeMin: instantOf(from, "00:00", this.#zone).toISOString(),
        timeMax: instantOf(addDays(to, 1), "00:00", this.#zone).toISOString(),
        singleEvents: true, orderBy: "startTime", maxResults: MAX_EVENTS, timeZone: this.#zone, q: query,
      }, signal);
      return { calendar, items: page.items ?? [], more: page.nextPageToken !== undefined };
    }));
    const all = pages.flatMap(({ calendar, items }) => items.filter((entry) => entry.status !== "cancelled").map((entry) => ({ calendar, entry })))
      .sort((a, b) => sortKey(a.entry, this.#zone) - sortKey(b.entry, this.#zone));
    const shown = all.slice(0, MAX_EVENTS);
    return {
      more: all.length > shown.length || pages.some((page) => page.more),
      // O nome de um calendário partilhado também é escrito por outra pessoa.
      external: shown.some(({ calendar, entry }) => !calendar.primary || !isOwn(entry)),
      starts: shown.map(({ entry: { start: { dateTime } } }) => (dateTime && today(this.#zone, new Date(dateTime)) === from ? clock(new Date(dateTime), this.#zone) : undefined)),
      events: shown.map(({ calendar, entry }) => ({
        title: cut(entry.summary, 200) ?? "(sem título)",
        when: span(entry.start, entry.end, this.#zone),
        calendar: calendar.primary ? undefined : cut(calendar.summaryOverride ?? calendar.summary, 100),
        location: cut(entry.location, 200),
        notes: cut(entry.description, 300),
        from: entry.organizer?.self || !calendar.primary ? undefined : cut(entry.organizer?.displayName ?? entry.organizer?.email, 100),
        declined: entry.attendees?.some((person) => person.self && person.responseStatus === "declined") ? true : undefined,
      })),
    };
  }

  /** Os que começam nos próximos minutos. Só o calendário dele: os partilhados podem ter jogos ou feriados. */
  async soon(minutes: number, now = new Date(), signal?: AbortSignal): Promise<Soon[]> {
    const until = now.getTime() + minutes * 60_000;
    const { items = [] } = await this.#account.get<{ items?: Entry[] }>(`${this.#account.hosts.calendar}/calendars/primary/events`, {
      timeMin: now.toISOString(), timeMax: new Date(until + 1_000).toISOString(), singleEvents: true, orderBy: "startTime", maxResults: 20,
    }, signal);
    return items.flatMap((entry) => {
      const start = Date.parse(entry.start.dateTime ?? "");
      // O Google também devolve os que já começaram e ainda não acabaram.
      if (!(start > now.getTime() && start <= until) || entry.status === "cancelled") return [];
      const guests = entry.attendees ?? [];
      if (guests.some((person) => person.self && person.responseStatus === "declined")) return [];
      return [{
        id: entry.id, title: cut(entry.summary, 200) ?? "", start: new Date(start), location: cut(entry.location, 200), notes: cut(entry.description, 1_000),
        people: guests.flatMap(({ self, resource, email, displayName }) => (self || resource || !email ? [] : [{ name: displayName ?? email, email }])),
      }];
    });
  }

  /** Sem convidados: convidar alguém envia um e-mail, e isso é outra ação. */
  async create(event: NewEvent, signal?: AbortSignal): Promise<{ title: string; when: string; link?: string | undefined }> {
    const minutes = event.minutes ?? 60;
    const start = event.time ? instantOf(event.date, event.time, this.#zone) : undefined;
    const body = {
      summary: event.title, location: event.location, description: event.notes,
      ...(start
        ? {
          start: { dateTime: start.toISOString(), timeZone: this.#zone },
          end: { dateTime: new Date(start.getTime() + minutes * 60_000).toISOString(), timeZone: this.#zone },
        }
        : { start: { date: addDays(event.date, 0) }, end: { date: addDays(event.date, 1) } }),
    };
    const made = await this.#account.post<Entry>(`${this.#account.hosts.calendar}/calendars/primary/events`, body, { sendUpdates: "none" }, signal);
    return { title: made.summary ?? event.title, when: span(made.start, made.end, this.#zone), link: made.htmlLink };
  }
}
