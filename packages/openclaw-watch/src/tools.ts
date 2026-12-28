import { consumeApproval } from "@astro/policy";
import type { HomeStore } from "./home.ts";
import { readPage, type Page } from "./page.ts";
import { isMet, money, type NewWatch, type Wanted, type Watch, type Watches } from "./watches.ts";
import { describe, findPlace, LONGEST_FORECAST, readForecast, type Forecast, type Get, type Place } from "./weather.ts";

export const WEATHER = "astro_weather";
export const WATCH = "astro_watch";
export const TOOLS = [WEATHER, WATCH];

export interface ToolSession {
  readonly sessionKey: string;
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
}

const text = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const answer = (details: unknown) => ({ content: [{ type: "text" as const, text: typeof details === "string" ? details : JSON.stringify(details) }], details });

export function createWeatherTool(get: Get, home: HomeStore, keep: (forecast: Forecast) => void, { assertCurrent }: Pick<ToolSession, "assertCurrent">) {
  return {
    name: WEATHER, label: "Previsão do tempo", catalogMode: "direct-only" as const,
    description: `Previsão do tempo para qualquer cidade, até ${LONGEST_FORECAST} dias. Sem place, é a cidade da pessoa.`,
    parameters: {
      type: "object", additionalProperties: false, required: [],
      properties: {
        place: text("Cidade, com o país se houver dúvida: \"Lisboa, Portugal\""),
        days: { type: "integer", minimum: 1, maximum: LONGEST_FORECAST, description: "Quantos dias, contando hoje. Omita para 3" },
        home: { type: "boolean", description: "true: place passa a ser a cidade da pessoa, com resumo de manhã e aviso antes da chuva" },
        alerts: { type: "boolean", description: "Liga ou desliga os avisos de chuva, vento e trovoada" },
      },
    },
    async execute(_id: string, params: unknown, signal?: AbortSignal) {
      assertCurrent();
      const { place: wanted, days = 3, home: isHome, alerts } = params as { place?: string; days?: number; home?: boolean; alerts?: boolean };
      if (isHome && !wanted) throw new Error("Falta place, com a cidade.");
      const saved = await home.get();
      const place: Place | undefined = wanted ? await findPlace(get, wanted, signal) : saved;
      if (!place) throw new Error(wanted ? "Não encontrei essa cidade. Confirme o nome com a pessoa." : "Ainda não sei a cidade da pessoa. Procure na memória ou pergunte, e chame com place e home true.");
      if (isHome) await home.set(place);
      if (alerts !== undefined && !await home.setAlerts(alerts)) throw new Error("Primeiro é preciso saber a cidade: chame com place e home true.");
      const forecast = await readForecast(get, place, Date.now(), signal);
      if (isHome || !wanted) keep(forecast);
      const changed = [isHome && `Guardado: ${place.name} é a cidade da pessoa.`, alerts !== undefined && `Avisos do tempo ${alerts ? "ligados" : "desligados"}.`].filter(Boolean);
      return answer([...changed, describe(forecast, Math.min(Math.max(Math.trunc(days), 1), LONGEST_FORECAST))].join("\n"));
    },
  };
}

const WANTED: readonly Wanted[] = ["price_below", "in_stock", "text_appears"];

function newWatch(params: Record<string, unknown>, sessionKey: string): NewWatch {
  const { label, url, wanted, price, phrase } = params;
  if (typeof label !== "string" || !label.trim() || label.length > 200) throw new Error("Falta label, curto.");
  if (typeof url !== "string" || !URL.canParse(url) || new URL(url).protocol !== "https:" || url.length > 2000) throw new Error("url tem de ser o endereço https da página.");
  if (!WANTED.includes(wanted as Wanted)) throw new Error("wanted desconhecido.");
  if (wanted === "price_below" && !(typeof price === "number" && price > 0)) throw new Error("Falta price: abaixo de que valor avisar.");
  if (wanted === "text_appears" && (typeof phrase !== "string" || phrase.trim().length < 3 || phrase.length > 200)) throw new Error("Falta phrase: o texto que deve aparecer, de 3 a 200 caracteres.");
  return {
    label: label.trim(), url, wanted: wanted as Wanted, sessionKey, currency: null,
    price: wanted === "price_below" ? price as number : null, phrase: wanted === "text_appears" ? (phrase as string).trim() : null,
  };
}

export function createWatchTool(get: Get, watches: Watches, { sessionKey, runId, assertCurrent }: ToolSession) {
  const present = ({ id, label, url, wanted, price, currency, phrase, lastPrice, failingSince, ended }: Watch) => ({
    id, label, url, wanted, ...(price !== null && { below: money(price, currency) }), ...(phrase !== null && { phrase }),
    ...(lastPrice !== null && { last_price: money(lastPrice, currency) }), ...(failingSince && !ended && { problem: "a última consulta falhou" }), ...(ended && { ended }),
  });
  return {
    name: WATCH, label: "Vigiar uma página", catalogMode: "direct-only" as const,
    description: "Vigia uma página da internet, de hora em hora, e avisa a pessoa quando o preço baixar, o produto voltar a haver ou um texto aparecer. Ao juntar, lê já a página e diz como está.",
    parameters: {
      type: "object", additionalProperties: false, required: ["action"],
      properties: {
        action: text("list: ver as vigias. add: juntar. remove: parar", { enum: ["list", "add", "remove"] }),
        id: text("Só com remove: o id de list"),
        label: text("O que se vigia, em poucas palavras: \"Fone Sony na Worten\""),
        url: text("Endereço da página, copiado tal e qual"),
        wanted: text("O que se espera", { enum: WANTED }),
        price: { type: "number", description: "Com price_below: avisar abaixo deste valor" },
        phrase: text("Com text_appears: o texto que deve aparecer na página"),
      },
    },
    async execute(toolCallId: string, input: unknown, signal?: AbortSignal) {
      assertCurrent();
      const params = input as Record<string, unknown>;
      if (params["action"] === "list") {
        const [active, ended] = await Promise.all([watches.active(), watches.ended(30)]);
        return answer({ active: active.map(present), ended: ended.map(present) });
      }
      if (!consumeApproval(runId, toolCallId)) throw new Error("Falta a autorização do usuário para mexer nas vigias.");
      if (params["action"] === "remove") {
        if (!await watches.remove(String(params["id"]))) throw new Error("Essa vigia não existe ou já terminou. Consulte a lista.");
        return answer({ removed: true });
      }
      if (params["action"] !== "add") throw new Error("action desconhecida.");
      const wanted = newWatch(params, sessionKey);
      const page: Page = readPage(await get(wanted.url, signal));
      const watch = { ...wanted, currency: page.price?.currency ?? null };
      let met: boolean;
      try {
        met = isMet(watch, page);
      } catch (error) {
        throw new Error(`Não dá para vigiar assim: ${(error as Error).message}. Tente outra loja, ou text_appears com um texto que só apareça quando acontecer.`);
      }
      const now = { ...(page.price && { price: money(page.price.amount, page.price.currency) }), ...(page.inStock !== undefined && { in_stock: page.inStock }) };
      if (met) return answer({ watching: false, reason: "Já aconteceu: não é preciso vigiar.", now });
      return answer({ watching: true, id: (await watches.add(watch, page.price?.amount)).id, now });
    },
  };
}
