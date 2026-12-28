import { forecastUrl, placeUrl, type Place } from "../src/weather.ts";

export const LISBON: Place = { name: "Lisboa, Distrito de Lisboa, Portugal", latitude: 38.72509, longitude: -9.1498, zone: "Europe/Lisbon" };
const HOUR = 3_600_000;

/** Uma resposta no formato da Open-Meteo, a partir da meia-noite de `day`, com chuva nas horas pedidas. */
export function forecastJson(day: string, { rainFrom = 99, rainTo = 99, gusts = 30, stormAt = 99 } = {}): string {
  const start = Date.parse(`${day}T00:00:00Z`) / 1000;
  const hours = Array.from({ length: 168 }, (_, i) => i);
  const wet = (i: number) => i > rainFrom && i <= rainTo;
  const days = Array.from({ length: 7 }, (_, i) => i);
  return JSON.stringify({
    latitude: 38.7, longitude: -9.1, timezone: "Europe/Lisbon", utc_offset_seconds: 0,
    current: { time: start, interval: 900, temperature_2m: 14.2, apparent_temperature: 12.1, weather_code: 3, wind_speed_10m: 18.4 },
    hourly: {
      time: hours.map((i) => start + i * 3600), temperature_2m: hours.map(() => 14),
      precipitation_probability: hours.map((i) => (wet(i) || i === stormAt + 1 ? 80 : 5)), precipitation: hours.map((i) => (wet(i) ? 1.2 : 0)),
      weather_code: hours.map((i) => (i === stormAt + 1 ? 95 : wet(i) ? 61 : 3)),
    },
    daily: {
      time: days.map((i) => start + i * 24 * 3600), weather_code: days.map((i) => (i === 0 && rainFrom < 24 ? 61 : 2)),
      temperature_2m_max: days.map(() => 16.4), temperature_2m_min: days.map(() => 9.1),
      precipitation_probability_max: days.map((i) => (i === 0 && rainFrom < 24 ? 80 : 5)), precipitation_sum: days.map(() => 0),
      wind_gusts_10m_max: days.map((i) => (i === 0 ? gusts : 20)),
    },
  });
}

/** O que a Open-Meteo devolveu mesmo a "Lisboa" em 28 de dezembro de 2026. */
export const PLACES = JSON.stringify({ results: [
  { id: 2267057, name: "Lisboa", latitude: 38.72509, longitude: -9.1498, elevation: 68, feature_code: "PPLC", country_code: "PT", timezone: "Europe/Lisbon", population: 517802, country: "Portugal", admin1: "Distrito de Lisboa", admin2: "Lisboa" },
  { id: 1043652, name: "Lisboa", latitude: -20.12056, longitude: 33.76583, elevation: 81, feature_code: "PPL", country_code: "MZ", timezone: "Africa/Maputo", country: "Moçambique", admin1: "Província de Sofala" },
], generationtime_ms: 0.1 });

export const pagesFor = (forecast: string) => ({ [placeUrl("Lisboa")]: PLACES, [forecastUrl(LISBON)]: forecast });
export const at = (iso: string) => Date.parse(`${iso}Z`);
export { HOUR };

export const shop = (price: string, stock: string) => `<html><head><title>Fone</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":["Product"],"name":"Fone","offers":{"@type":"Offer","price":"${price}","priceCurrency":"EUR","availability":"https://schema.org/${stock}"}}]}</script>
</head><body><h1>Fone</h1><p>${"Um fone muito bom. ".repeat(10)}</p></body></html>`;

/** Um feed no formato do Google Notícias. */
export const rss = (...items: Array<{ title: string; source?: string; link?: string; at?: Date }>) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Tema</title><link>https://news.google.com/</link>
${items.map(({ title, source = "Jornal", link = "https://news.google.com/rss/articles/abc?oc=5", at = new Date() }) =>
  `<item><title>${title} - ${source}</title><link>${link}</link><guid isPermaLink="false">abc</guid><pubDate>${at.toUTCString()}</pubDate><description>&lt;a href="x"&gt;y&lt;/a&gt;</description><source url="https://jornal.example">${source}</source></item>`).join("\n")}
</channel></rss>`;
