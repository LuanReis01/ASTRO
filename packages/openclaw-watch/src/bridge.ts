import { describe, type Forecast } from "./weather.ts";

/**
 * A última previsão para a cidade da pessoa. Cada plugin leva a sua cópia deste módulo, por isso
 * fica no processo e não no módulo.
 */
const KEY = Symbol.for("astro.watch.weather");
const shared = globalThis as { [KEY]?: Forecast | undefined };
/** Uma previsão mais velha do que isto já não se diz. */
const STALE_MS = 3 * 3_600_000;

export function keepWeather(forecast: Forecast | undefined): void { shared[KEY] = forecast; }

/** Já consultada, por isso não atrasa a resposta. Nada, se não houver cidade ou se a previsão for velha. */
export function homeWeather(days: number, now = Date.now()): string | undefined {
  const forecast = shared[KEY];
  return forecast && now - forecast.readAt < STALE_MS ? describe(forecast, days, now) : undefined;
}
