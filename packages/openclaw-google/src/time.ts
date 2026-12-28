/** A hora local de um instante, contada como se fosse UTC. */
function wall(instant: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(instant);
  const of = (type: string) => Number(parts.find((part) => part.type === type)!.value);
  return Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"), of("second"));
}

/** O instante em que os relógios do fuso marcam esta data e hora. */
export function instantOf(date: string, time: string, zone: string): Date {
  const target = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(target) || new Date(target).toISOString().slice(0, 10) !== date) throw new Error(`Data ou hora inválida: ${date} ${time}`);
  // Duas voltas chegam: a primeira acerta a diferença, a segunda corrige-a se a hora mudou pelo meio.
  let instant = target;
  for (let turn = 0; turn < 2; turn++) instant += target - wall(instant, zone);
  return new Date(instant);
}

export const today = (zone: string, now = new Date()): string => new Date(wall(now.getTime(), zone)).toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) throw new Error(`Data inválida: ${date}`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** "segunda-feira, 28 de dezembro de 2026 às 15:00" */
export const at = (instant: Date, zone: string): string =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeStyle: "short", timeZone: zone }).format(instant);
export const clock = (instant: Date, zone: string): string => new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: zone }).format(instant);
export const day = (date: string): string => new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
