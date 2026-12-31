/** Que lembretes se veem a contar, e quanto falta. Não depende do navegador. */
import type { Coming } from "./panel.ts";

const HOUR = 60 * 60_000;
/** O aviso sai até 10 segundos depois da hora. Mais do que isto, já não é uma contagem. */
const OVER = 60_000;
const MOST = 3;

/** Só os que acontecem uma vez: uma rotina de todos os dias não é um temporizador. */
export const soon = (upcoming: readonly Coming[], now: number): Coming[] =>
  upcoming.filter(({ kind, repeat, at }) => kind === "reminder" && repeat === null && at - now <= HOUR && now - at < OVER).sort((a, b) => a.at - b.at).slice(0, MOST);

/** "9:05", ou "agora" quando chega. */
export function left(at: number, now: number): string {
  const seconds = Math.ceil((at - now) / 1000);
  return seconds <= 0 ? "agora" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
