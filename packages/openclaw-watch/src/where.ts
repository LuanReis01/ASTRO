import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Place } from "./weather.ts";

/** O que a página disse para um pedido: o telemóvel onde está, o computador que é o de casa, ou porque não deu. */
export type Spot =
  | { readonly at: "home" }
  | { readonly latitude: number; readonly longitude: number; readonly accuracy: number }
  | { readonly problem: "denied" | "unavailable" };

const KEEP_MS = 10 * 60_000;
const MOST = 20;
/** Mais perto de casa do que isto, conta como estar em casa: a previsão é a mesma. */
export const HOME_KM = 10;
/** Uma terra pequena diz-se com a cidade a que está encostada. */
const AROUND_KM = 15;
const CITY = 50_000;

/** Lê o que a página mandou, ou nada se não tiver sentido. */
export function readSpot(params: Readonly<Record<string, unknown>>): Spot | undefined {
  const { at, latitude, longitude, accuracy, problem } = params;
  if (at === "home") return { at };
  if (problem === "denied" || problem === "unavailable") return { problem };
  const within = (value: unknown, most: number): value is number => typeof value === "number" && Math.abs(value) <= most;
  return within(latitude, 90) && within(longitude, 180) && typeof accuracy === "number" && accuracy >= 0 ? { latitude, longitude, accuracy } : undefined;
}

/** Só em memória e só por uns minutos: não fica nenhum registo de por onde a pessoa andou. */
export class Spots {
  readonly #spots = new Map<string, { readonly spot: Spot; readonly at: number }>();

  put(runId: string, spot: Spot, now = Date.now()): void {
    this.#clean(now);
    this.#spots.set(runId, { spot, at: now });
    if (this.#spots.size > MOST) this.#spots.delete(this.#spots.keys().next().value!);
  }
  of(runId: string | undefined, now = Date.now()): Spot | undefined {
    this.#clean(now);
    return runId === undefined ? undefined : this.#spots.get(runId)?.spot;
  }
  #clean(now: number): void {
    for (const [id, { at }] of this.#spots) if (now - at > KEEP_MS) this.#spots.delete(id);
  }
}

type Point = Pick<Place, "latitude" | "longitude">;
const RAD = Math.PI / 180;
/** Em quilómetros, em linha reta. */
export function distance(a: Point, b: Point): number {
  const h = Math.sin((b.latitude - a.latitude) * RAD / 2) ** 2 + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin((b.longitude - a.longitude) * RAD / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// No pacote, o ficheiro fica ao lado do código. Lê-se só quando faz falta: são poucas vezes por dia.
const FILE = [join(import.meta.dirname, "lugares.tsv.gz"), join(import.meta.dirname, "../lugares/lugares.tsv.gz")];
const COUNTRY = new Intl.DisplayNames("pt", { type: "region" });

/** "Rio Tinto, perto de Porto, Portugal". Nada, se não houver nenhuma terra por perto. */
export function nameOf(here: Point): string | undefined {
  let near: { name: string; country: string; km: number; people: number } | undefined;
  let city: typeof near;
  for (const line of gunzipSync(readFileSync(FILE.find(existsSync)!)).toString("utf8").split("\n")) {
    const [name = "", country = "", latitude, longitude, people] = line.split("\t");
    const there = { latitude: Number(latitude), longitude: Number(longitude) };
    if (Math.abs(there.latitude - here.latitude) > 0.5) continue;
    const one = { name, country, km: distance(here, there), people: Number(people) };
    if (!near || one.km < near.km) near = one;
    if (one.people >= CITY && one.km <= AROUND_KM && (!city || one.km < city.km)) city = one;
  }
  if (!near || near.km > 50) return undefined;
  const beside = near.people < CITY && city && city.name !== near.name ? `, perto de ${city.name}` : "";
  return `${near.name}${beside}, ${COUNTRY.of(near.country) ?? near.country}`;
}

/** Está fora de casa: a previsão guardada, que é a de casa, não serve. */
export const isAway = (spot: Spot | undefined, home: Point | undefined): boolean =>
  spot !== undefined && "latitude" in spot && (home === undefined || distance(spot, home) > HOME_KM);

/** O que o modelo fica a saber. As coordenadas não vão. */
export function tellWhere(spot: Spot, home: Place | undefined): string {
  if ("problem" in spot) {
    return spot.problem === "denied"
      ? "O telemóvel não deixou ler a localização. Diga isso em uma frase e como se liga: nos Ajustes do iPhone, Privacidade e Segurança, Serviços de Localização, escolher o navegador e permitir durante o uso. Se o pedido precisar, pergunte em que cidade está."
      : "O telemóvel não conseguiu dizer onde está agora. Se o pedido precisar, diga isso e pergunte em que cidade está.";
  }
  if ("at" in spot || !isAway(spot, home)) return home ? `A pessoa está em casa ou lá perto: ${home.name}. "Aqui" e "daqui" são lá.` : "A pessoa está no computador, em casa, mas a cidade ainda não está guardada: pergunte qual é.";
  const name = nameOf(spot);
  if (!name) return "O telemóvel deu a localização, mas não há nenhuma terra conhecida por perto. Pergunte onde está.";
  return `A pessoa está agora em ${name}. É a localização do telemóvel, lida para este pedido: "aqui" e "daqui" são lá, e não em casa. Para o tempo ou uma pesquisa, use esse nome. Não a guarde na memória.`;
}
