import { describe, type Forecast } from "./weather.ts";

/**
 * A última previsão para a cidade da pessoa. Cada plugin leva a sua cópia deste módulo, por isso
 * fica no processo e não no módulo.
 */
const KEY = Symbol.for("astro.watch.weather");
const shared = globalThis as { [KEY]?: Forecast | undefined };
/** Uma previsão mais velha do que isto já não se diz. */
const STALE_MS = 3 * 3_600_000;
/** Lê-se de meia em meia hora. Duas leituras falhadas, e já não se afirma nada sem o modelo. */
const FRESH_MS = 90 * 60_000;

export function keepWeather(forecast: Forecast | undefined): void { shared[KEY] = forecast; }

/** A própria previsão, só enquanto está fresca: responde-se com ela sem o modelo. */
export function freshWeather(now = Date.now()): Forecast | undefined {
  const forecast = shared[KEY];
  return forecast && now - forecast.readAt < FRESH_MS ? forecast : undefined;
}

/** Já consultada, por isso não atrasa a resposta. Nada, se não houver cidade ou se a previsão for velha. */
export function homeWeather(days: number, now = Date.now()): string | undefined {
  const forecast = shared[KEY];
  return forecast && now - forecast.readAt < STALE_MS ? describe(forecast, days, now) : undefined;
}
