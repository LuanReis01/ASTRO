import { linksIn, normalize } from "./links.ts";
import type { Run } from "./runs.ts";

export interface Found { readonly title: string; readonly url: string; readonly text: string }

export interface Web {
  search(query: string, signal: AbortSignal): Promise<readonly Found[]>;
  /** O texto de uma página. Lança se não abrir. */
  open(url: string, signal: AbortSignal): Promise<string>;
  /** Avisa que uma página não abriu. */
  failed(url: string, error: unknown): void;
}

const MOST_SEARCHES = 3;
const MOST_PAGES = 5;
const MOST_PER_SITE = 2;
/** O que demorar mais do que isto fica de fora: o agente ainda pode pedi-lo. */
const SEARCH_MS = 4_000;
const PAGES_MS = 5_000;
const LONGEST_PAGE = 8_000;

/** Um resultado de cada pesquisa de cada vez, os melhores primeiro, sem encher tudo com um só site. */
export function choose(asked: readonly string[], searches: ReadonlyArray<readonly Found[]>): string[] {
  const chosen = new Map<string, string>();
  const sites = new Map<string, number>();
  const add = (url: string, limit: number) => {
    const page = normalize(url);
    // O resto lê-o o agente, se quiser.
    if (!page?.startsWith("https://") || chosen.has(page) || chosen.size >= MOST_PAGES) return;
    const site = new URL(page).hostname.replace(/^www\./, "");
    const count = sites.get(site) ?? 0;
    if (count >= limit) return;
    sites.set(site, count + 1);
    chosen.set(page, url);
  };
  for (const url of asked) add(url, MOST_PAGES);
  for (let rank = 0; rank < Math.max(0, ...searches.map((one) => one.length)); rank++) {
    for (const one of searches) { const found = one[rank]; if (found) add(found.url, MOST_PER_SITE); }
  }
  return [...chosen.values()];
}

/**
 * Faz logo as primeiras pesquisas e abre as melhores páginas, tudo ao mesmo tempo. Cada passo que
 * o agente dá sozinho custa uma ida e volta ao modelo, e ele abre as páginas uma a uma.
 * O que falhar não impede nada: o agente continua a ter as ferramentas dele.
 */
export async function lookAhead(web: Web, run: Run, task: string, queries: readonly string[], mayOpen: boolean, signal: AbortSignal | undefined): Promise<string | undefined> {
  const within = (ms: number) => AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);
  const count = (tool: string, times: number) => { if (times > 0) run.calls.set(tool, (run.calls.get(tool) ?? 0) + times); };
  const wanted = [...new Set(queries.map((query) => query.trim()).filter(Boolean))].slice(0, MOST_SEARCHES);

  const searching = within(SEARCH_MS);
  count("web_search", wanted.length);
  const searches = await Promise.all(wanted.map((query) => web.search(query, searching).catch(() => [])));
  for (const { url, text } of searches.flat()) run.seen.read(`${url} ${text}`);

  // Só os endereços que a pessoa escreveu, ou que vieram da pesquisa: o pedido foi escrito por um modelo.
  const asked = linksIn(task).filter((link) => run.seen.allows(link));
  const urls = mayOpen ? choose(asked, searches) : [];
  const opening = within(PAGES_MS);
  count("web_fetch", urls.length);
  const pages = await Promise.all(urls.map(async (url) => {
    try {
      const text = await web.open(url, opening);
      if (text.length < 100) throw new Error("quase sem texto");
      run.seen.opened.add(url);
      run.seen.read(text);
      run.texts.set(normalize(url) ?? url, text);
      return { url, text: text.slice(0, LONGEST_PAGE), ...(text.length > LONGEST_PAGE && { cut: true }) };
    } catch (error) {
      if (!signal?.aborted) web.failed(url, error);
      return { url, failed: true };
    }
  }));
  const results = wanted.flatMap((query, index) => (searches[index]!.length ? [{ query, results: searches[index] }] : []));
  if (results.length === 0 && !pages.some((page) => "text" in page)) return undefined;
  return JSON.stringify({ searches: results, ...(pages.length > 0 && { pages }) });
}
