import type { Entry } from "./agenda.ts";

const DAYS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

/** "sábado, 27 de dezembro de 2026 às 18:00" */
export const when = (date: Date, zone: string): string =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeStyle: "short", timeZone: zone }).format(date);

export function rhythm({ repeat, days }: Pick<Entry, "repeat" | "days">): string {
  if (repeat === "once") return "uma vez";
  if (repeat === "monthly") return "todos os meses";
  if (repeat === "yearly") return "todos os anos";
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return "todos os dias";
  if (sorted.join() === "1,2,3,4,5") return "dias úteis";
  return `toda semana: ${sorted.map((day) => DAYS[day - 1]).join(", ")}`;
}
