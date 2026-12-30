import { capital, dayOf, END, followIn, plain, START, WHEN } from "@astro/openclaw-agenda/days";
import { dayIn, findPlace, sky, wetTimes, type Forecast, type Get, type Place } from "./weather.ts";

const NOW = "agora|la fora|neste momento";
const TIMES = `(?: (${WHEN}|${NOW}))?`;
const is = (body: string) => new RegExp(`^${START}(?:${body})${TIMES}${END}$`);
const RAIN = is("(?:sera que )?(?:vai chover|deve chover|chove|esta chovendo|vai ter chuva|tem chuva)|(?:eu )?(?:preciso|vou precisar) (?:de |levar )(?:um )?guarda chuva");
const HEAT = is("quantos graus (?:estao|esta|faz|tem|vai fazer)|qual (?:e )?a temperatura|(?:esta|vai estar|faz|vai fazer|vai ser) (?:muito )?(?:frio|calor)");
const SKY = is("(?:como|qual)(?: e que)? (?:e |esta |vai estar |fica |vai ficar |vai ser )?(?:o tempo|o clima|a previsao(?: do tempo)?)|(?:a )?previsao do tempo");

export type WeatherAsk = "rain" | "heat" | "sky";

const degrees = (value: number) => {
  const round = Math.round(value);
  return `${round < 0 ? "menos " : ""}${Math.abs(round)} ${Math.abs(round) === 1 ? "grau" : "graus"}`;
};

/** "com céu limpo", "com chuva". */
const withSky = (code: number) => (sky(code) === "nublado" ? "com céu nublado" : `com ${sky(code)}`);

/** A resposta, se a mensagem só pergunta pelo tempo na cidade da pessoa. O resto é com o modelo. */
export function weatherReply(message: string, forecast: Forecast, following: WeatherAsk | undefined, now = Date.now()): { readonly kind: WeatherAsk; readonly text: string } | undefined {
  if (message.length > 80) return undefined;
  const said = plain(message);
  let kind: WeatherAsk | undefined;
  let when: string | undefined;
  for (const [one, pattern] of [["rain", RAIN], ["heat", HEAT], ["sky", SKY]] as const) {
    const found = pattern.exec(said);
    if (found) [kind, when] = [one, found[1]];
  }
  if (!kind && following) {
    when = followIn(message);
    if (when) kind = following;
  }
  if (!kind) return undefined;
  const { zone } = forecast.place;
  const day = dayOf(when ?? "hoje", zone, now);
  const that = day && forecast.days.find(({ start }) => dayIn(start, zone) === day.date);
  if (!day || !that) return undefined;
  const city = forecast.place.name.split(",")[0]!;
  const today = day.ahead === 0;
  // De hoje só conta o que falta.
  const left = forecast.hours.filter(({ start }) => dayIn(start, zone) === day.date && start + 3_600_000 > now);
  const chance = Math.round(left.length ? Math.max(...left.map((hour) => hour.chance)) : that.chance);
  const times = wetTimes(forecast, day.date, now);
  const raining = today && /chuva|garoa|trovoada/.test(sky(forecast.now.code));
  const rain = raining ? `Está chovendo agora em ${city}${times.length ? `, e hoje ainda deve chover ${times.join(" e ")}` : ""}.`
    : times.length ? `Sim, ${day.name} deve chover em ${city} ${times.join(" e ")}. A chance é de ${chance}%.`
    : chance >= 50 ? `Pode chover ${day.name} em ${city}, mas pouco. A chance é de ${chance}%.`
    : chance >= 20 ? `É pouco provável: ${day.name} a chance de chuva em ${city} é de ${chance}%.`
    : `Não, ${day.name} não deve chover em ${city}.`;
  if (kind === "rain") return { kind, text: rain };
  const range = `${degrees(that.min).replace(/ graus?$/, "")} e ${degrees(that.max)}`;
  const { temperature, feels } = forecast.now;
  if (kind === "heat") {
    return { kind, text: today
      ? `Agora ${Math.abs(Math.round(temperature)) === 1 ? "está" : "estão"} ${degrees(temperature)} em ${city}${Math.abs(temperature - feels) >= 2 ? `, com sensação de ${degrees(feels)}` : ""}. Hoje fica entre ${range}.`
      : `${capital(day.name)}, em ${city}, fica entre ${range}.` };
  }
  const wet = times.length ? `Deve chover ${times.join(" e ")}.` : chance >= 20 ? `A chance de chuva é de ${chance}%.` : "Não deve chover.";
  const wind = that.gusts >= 50 ? ` O vento pode chegar a ${Math.round(that.gusts)} quilômetros por hora.` : "";
  return { kind, text: today
    ? `Agora ${Math.abs(Math.round(temperature)) === 1 ? "está" : "estão"} ${degrees(temperature)} em ${city}, ${withSky(forecast.now.code)}. Hoje a máxima é de ${degrees(that.max)}. ${wet}${wind}`
    : `${capital(day.name)}, em ${city}, ${sky(that.code)}, entre ${range}. ${wet}${wind}` };
}

const LIVES = new RegExp(`^${START}(?:(?:eu )?(?:agora )?(?:moro|vivo|resido)(?: agora)? (?:em|n[oa]s?)|(?:a )?minha (?:casa|morada) (?:e|fica) (?:em|n[oa]s?)) (.+?)(?: agora)?${END}$`);
const MOVED = new RegExp(`^${START}(?:eu )?(?:agora )?(?:(?:me |ja )*mudei(?: me)?) (?:para|pra|pro) (?:[oa]s? )?(.+?)(?: (?:hoje|ontem|agora|n?est[ea] (?:semana|mes|ano)|n?[ao] (?:semana|mes|ano) passad[oa]))?${END}$`);
/** Vêm depois de "moro em" e não são uma cidade. */
const NOWHERE = /\b(?:casa|paz|apartamento|andar|familia|comunidade|uniao|harmonia|cidade|aldeia|vila$|campo$|uma?|interior|litoral|estrangeiro|hotel|quarto|rua|avenida|praca|bairro|perto|longe|sozinh[oa]|meus?|minhas?|com|sem|mas|porque|que|desde|ha|faz)\b/;

/** "Moro em Braga": a cidade, como foi dita. Só quando a frase não diz mais nada. */
export function homeSaid(message: string): { readonly name: string; readonly moved: boolean } | undefined {
  if (message.length > 80 || /\?/.test(message)) return undefined;
  const said = plain(message);
  const lives = LIVES.exec(said)?.[1];
  const name = lives ?? MOVED.exec(said)?.[1];
  if (!name || name.length < 2 || name.split(" ").length > 5 || NOWHERE.test(name)) return undefined;
  // Como ela o disse, com acentos: é assim que se procura.
  const from = said.slice(0, ` ${said} `.lastIndexOf(` ${name} `)).split(" ").filter(Boolean).length;
  const words = message.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
  return { name: words.slice(from, from + name.split(" ").length).join(" "), moved: lives === undefined };
}

/** A cidade que ela disse, primeiro no país dela. Tem de ter esse nome: o serviço também devolve parecidos. */
export async function homeIn(get: Get, { name, moved }: { readonly name: string; readonly moved: boolean }, country: string | undefined, signal: AbortSignal): Promise<Place | undefined> {
  if (country && plain(country) === plain(name)) return undefined;
  const same = (place: Place | undefined) => place && plain(place.name.split(",")[0]!) === plain(name) ? place : undefined;
  const near = country ? same(await findPlace(get, `${name}, ${country}`, signal)) : undefined;
  // "Mudei para" também se diz de um telemóvel ou de um clube: fora do país dela, decide o modelo.
  return near ?? (moved ? undefined : same(await findPlace(get, name, signal)));
}
