import { linksIn, normalize } from "./links.ts";
import type { Run } from "./runs.ts";

export interface Found { readonly title: string; readonly url: string; readonly text: string }

export interface Web {
  search(query: string, signal: AbortSignal): Promise<readonly Found[]>;
  /** O texto de uma página. Lança se não abrir. */
  open(url: string, signal: AbortSignal): Promise<string>;
  /** Avisa que uma página não abriu. */
  failed(url: string, error: unknown): void;
  /** O site recusou há pouco a leitura: não vale a pena insistir. */
  refuses(url: string): boolean;
}

export const MOST_SEARCHES = 3;
export const MOST_PAGES = 5;
/** Antes de o agente começar leem-se mais: ler custa pouco, e pedir mais uma vez custa uma volta ao modelo. */
const PAGES_AHEAD = 8;
const MOST_PER_SITE = 2;
/** Os limites do trabalho inteiro, seja quem for que pede. */
export const MOST_IN_ALL = { web_search: 8, pages: 20 } as const;
/** O que demorar mais do que isto fica de fora: o agente ainda pode pedi-lo. */
const SEARCH_MS = 4_000;
const PAGES_MS = 5_000;
/** Com quatro páginas lidas, as que faltam só têm mais um instante: uma presa não atrasa as outras. */
const ENOUGH_PAGES = 4;
const GRACE_MS = 1_500;
/** Menos do que isto é um aviso ou uma página que só se vê com JavaScript. */
const LEAST_TEXT = 100;
/** Várias páginas longas não cabem numa só resposta de ferramenta. */
const LONGEST_PAGE = 8_000;
const LONGEST_OF_FEW = 12_000;

/** Todos os resultados por ordem: um de cada pesquisa de cada vez, os melhores primeiro. */
export function rank(searches: ReadonlyArray<readonly Found[]>): string[] {
  const ranked = new Map<string, string>();
  for (let place = 0; place < Math.max(0, ...searches.map((one) => one.length)); place++) {
    for (const one of searches) {
      const url = one[place]?.url ?? "";
      const page = normalize(url);
      if (page?.startsWith("https://") && !ranked.has(page)) ranked.set(page, url);
    }
  }
  return [...ranked.values()];
}

type Page = { readonly url: string; readonly text: string } | { readonly url: string; readonly failed: string };

export interface Wanted {
  readonly searches: readonly string[];
  /** Páginas pedidas pelo endereço. Abrem-se antes das que vierem das pesquisas. */
  readonly pages: readonly string[];
  /** Foi a pessoa que as pediu: tenta-se mesmo num site que costuma recusar. */
  readonly insist?: boolean;
  /** Quantas páginas se abrem ao mesmo tempo. */
  readonly places?: number;
  readonly mayOpen: boolean;
  readonly signal: AbortSignal | undefined;
}

/**
 * Pesquisa e abre páginas, tudo ao mesmo tempo. Cada passo que o agente dá sozinho custa uma ida e
 * volta ao modelo, e as ferramentas do OpenClaw correm uma a uma mesmo quando ele as pede juntas.
 * Quando uma página falha, abre-se logo o resultado seguinte, sem ficar num só site.
 */
export async function gather(web: Web, run: Run, { searches: queries, pages: asked, insist = false, places = MOST_PAGES, mayOpen, signal }: Wanted) {
  const within = (ms: number) => AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);
  const left = (tool: keyof typeof MOST_IN_ALL) => Math.max(0, MOST_IN_ALL[tool] - (run.calls.get(tool) ?? 0));
  const count = (tool: string, times: number) => { if (times > 0) run.calls.set(tool, (run.calls.get(tool) ?? 0) + times); };
  const wanted = [...new Set(queries.map((query) => query.trim()).filter(Boolean))].slice(0, Math.min(MOST_SEARCHES, left("web_search")));

  const enough = new AbortController();
  let read = 0;
  const opening = new Map<string, Promise<Page>>();
  const sites = new Map<string, number>();
  const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
  const open = (url: string, stop: AbortSignal, least = 1): Promise<Page> => {
    sites.set(siteOf(url), (sites.get(siteOf(url)) ?? 0) + 1);
    count("pages", 1);
    const page = (async (): Promise<Page> => {
      try {
        const text = await web.open(url, stop);
        if (text.length < least) throw new Error("quase sem texto");
        run.seen.opened.add(url);
        run.seen.read(text);
        run.texts.set(normalize(url) ?? url, text);
        if (++read === ENOUGH_PAGES) setTimeout(() => enough.abort(), GRACE_MS).unref();
        return { url, text };
      } catch (error) {
        if (!signal?.aborted) web.failed(url, error);
        return { url, failed: "não abriu: use outra fonte" };
      }
    })();
    opening.set(normalize(url)!, page);
    return page;
  };

  const refused: Page[] = [];
  const direct: string[] = [];
  for (const url of new Set(asked)) {
    const page = normalize(url);
    const refuse = (failed: string) => refused.push({ url, failed });
    if (!mayOpen || !page || !run.seen.allows(url)) refuse("só pode abrir um endereço que apareceu em um resultado ou em uma página já lida, copiado tal e qual");
    else if (!page.startsWith("https://")) refuse("só abre endereços https");
    else if (direct.length >= Math.min(places, left("pages"))) refuse("páginas demais de uma vez, ou limite deste trabalho");
    else if (!insist && web.refuses(url)) refuse("este site não deixa ler: use outra fonte");
    else direct.push(url);
  }

  const searching = within(SEARCH_MS);
  count("web_search", wanted.length);
  const searched = Promise.all(wanted.map((query) => web.search(query, searching).catch(() => []))).then((searches) => {
    for (const { url, text } of searches.flat()) run.seen.read(`${url} ${text}`);
    return { searches, candidates: mayOpen ? rank(searches) : [], stop: AbortSignal.any([within(PAGES_MS), enough.signal]) };
  });

  // Os lugares são primeiro para as páginas pedidas, que não esperam pelas pesquisas, e depois para os melhores resultados.
  // Quando uma não abre, o lugar fica com o resultado seguinte, enquanto houver tempo.
  const first = within(PAGES_MS);
  const started = direct.map((url) => open(url, first));
  await Promise.all(Array.from({ length: places }, async (_, place) => {
    if (started[place] && "text" in await started[place]) return;
    const { candidates, stop } = await searched;
    while (!stop.aborted && left("pages") > 0) {
      const url = candidates.shift();
      if (url === undefined) return;
      const page = normalize(url)!;
      if (opening.has(page) || run.texts.has(page) || web.refuses(url) || (sites.get(siteOf(url)) ?? 0) >= MOST_PER_SITE) continue;
      if ("text" in await open(url, stop, LEAST_TEXT)) return;
    }
  }));

  const { searches } = await searched;
  const pages = [...await Promise.all(opening.values()), ...refused];
  const longest = pages.filter((page) => "text" in page).length > 2 ? LONGEST_PAGE : LONGEST_OF_FEW;
  return {
    searches: wanted.map((query, index) => ({ query, results: searches[index]! })),
    pages: pages.map((page) => ("text" in page && page.text.length > longest ? { url: page.url, text: page.text.slice(0, longest), cut: true } : page)),
  };
}

/** O que se lê antes de o agente começar. Se não der nada, ele começa do zero. */
export async function lookAhead(web: Web, run: Run, task: string, queries: readonly string[], mayOpen: boolean, signal: AbortSignal | undefined): Promise<string | undefined> {
  // Só os endereços que a pessoa escreveu: o pedido foi escrito por um modelo.
  const asked = mayOpen ? linksIn(task).filter((link) => run.seen.allows(link)) : [];
  const { searches, pages } = await gather(web, run, { searches: queries, pages: asked, insist: true, places: PAGES_AHEAD, mayOpen, signal });
  const results = searches.filter((one) => one.results.length > 0);
  if (results.length === 0 && !pages.some((page) => "text" in page)) return undefined;
  return JSON.stringify({ searches: results, ...(pages.length > 0 && { pages }) });
}
