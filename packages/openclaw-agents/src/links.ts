const LINK = /https?:\/\/[^\s"'<>\\\][{}|`]+/gi;

/** A mesma página, escrita de outra maneira. Nada quando não é um endereço da Internet. */
export function normalize(link: string): string | undefined {
  if (!URL.canParse(link)) return undefined;
  const url = new URL(link);
  if (url.protocol !== "http:" && url.protocol !== "https:" || url.username || url.password) return undefined;
  url.hash = "";
  return url.href.replace(/\/$/, "");
}

/** Tira a pontuação da frase, e um parêntese que não foi aberto no endereço. */
function trim(link: string): string {
  for (let text = link; ;) {
    const last = text.at(-1) ?? "";
    const unmatched = last === ")" && text.split(")").length > text.split("(").length;
    if (!unmatched && !/[.,;:!?*_]/.test(last)) return text;
    text = text.slice(0, -1);
  }
}

const written = (text: string) => (text.match(LINK) ?? []).map(trim);
export const linksIn = (text: string): string[] => written(text).flatMap((link) => normalize(link) ?? []);

/**
 * Os endereços que uma pesquisa pode abrir: os que a pessoa escreveu e os que apareceram, tal e
 * qual, em resultados e páginas já lidas. Um endereço composto pelo modelo podia levar dados para
 * fora, a mando de uma página maliciosa, por isso não se abre.
 */
export class Seen {
  readonly #links = new Set<string>();
  readonly #homes = new Set<string>();
  /** As páginas que se abriram mesmo. */
  readonly opened = new Set<string>();

  constructor(links: readonly string[] = []) { this.#add(links); }

  read(text: string): void { this.#add(linksIn(text)); }

  /** Vale também a página inicial de um site que já apareceu: não tem onde levar dados. */
  allows(link: string): boolean {
    const page = normalize(link);
    return page !== undefined && (this.#links.has(page) || this.#homes.has(page));
  }

  /** Tira de um relatório os endereços que não vieram de lado nenhum. */
  confirm(report: string): string {
    return report.replace(LINK, (match) => {
      const link = trim(match);
      return this.allows(link) ? match : `[endereço não confirmado]${match.slice(link.length)}`;
    });
  }

  #add(links: readonly string[]): void {
    for (const link of links) {
      this.#links.add(link);
      this.#homes.add(new URL(link).origin);
    }
  }
}

const MOST_LINKS = 50;
const MOST_CONVERSATIONS = 200;

/** Os últimos endereços que a pessoa escreveu em cada conversa. */
export class Given {
  readonly #links = new Map<string, string[]>();

  note(sessionKey: string, message: string): void {
    const links = linksIn(message);
    if (links.length === 0) return;
    const all = [...(this.#links.get(sessionKey) ?? []), ...links].slice(-MOST_LINKS);
    this.#links.delete(sessionKey);
    this.#links.set(sessionKey, all);
    if (this.#links.size > MOST_CONVERSATIONS) this.#links.delete(this.#links.keys().next().value!);
  }

  of(sessionKey: string): readonly string[] { return this.#links.get(sessionKey) ?? []; }
}
