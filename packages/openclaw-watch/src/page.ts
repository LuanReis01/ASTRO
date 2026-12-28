/** O que se lê de uma página de loja ou de qualquer outra. Daqui só saem números e sim ou não: o texto dela não chega ao modelo. */
export interface Page {
  readonly price?: { readonly amount: number; readonly currency: string | undefined };
  readonly inStock?: boolean;
  /** Falso se quase não traz texto: só se constrói num navegador, ou o site travou a consulta. */
  readonly readable: boolean;
  has(phrase: string): boolean;
}

/** "1.299,00", "1,299.00", "49.9" ou 49.9. */
export function amountOf(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const digits = value.replace(/[^\d.,]/g, "");
  const last = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
  const separators = digits.match(/[.,]/g) ?? [];
  // Um só tipo de separador, com três algarismos a seguir, separa milhares.
  const thousands = new Set(separators).size === 1 && digits.length - last - 1 === 3 && !/^0/.test(digits);
  const whole = last < 0 || thousands ? digits.replace(/[.,]/g, "") : `${digits.slice(0, last).replace(/[.,]/g, "")}.${digits.slice(last + 1)}`;
  const amount = Number(whole);
  return whole !== "" && Number.isFinite(amount) && amount > 0 ? amount : undefined;
}
const currencyOf = (value: unknown) => typeof value === "string" && /^[A-Za-z]{3}$/.test(value.trim()) ? value.trim().toUpperCase() : undefined;

type Json = Record<string, unknown>;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** O primeiro produto descrito para motores de busca. Os que vêm depois costumam ser sugestões. */
function productIn(value: unknown, depth = 0): Json | undefined {
  if (depth > 8) return undefined;
  if (Array.isArray(value)) {
    for (const one of value) { const found = productIn(one, depth + 1); if (found) return found; }
    return undefined;
  }
  if (!isObject(value)) return undefined;
  if (list(value["@type"]).some((type) => type === "Product" || type === "ProductGroup" || type === "IndividualProduct")) return value;
  return productIn(value["@graph"], depth + 1) ?? productIn(value["mainEntity"], depth + 1);
}

function offersOf(product: Json, depth = 0): Json[] {
  if (depth > 3) return [];
  const own = list(product["offers"]).filter(isObject).flatMap((offer) => {
    const inner = list(offer["offers"]).filter(isObject);
    return inner.length > 0 ? inner : [offer];
  });
  return own.length > 0 ? own : list(product["hasVariant"]).filter(isObject).flatMap((one) => offersOf(one, depth + 1));
}

const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (_, dec?: string, hex?: string, name?: string) => {
  if (name) return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " } as Record<string, string>)[name.toLowerCase()]!;
  const point = dec ? Number(dec) : Number.parseInt(hex!, 16);
  return point <= 0x10ffff ? String.fromCodePoint(point) : " ";
});
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name, a, b, c] of tag.matchAll(/(?<![\w:-])([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) found[name!.toLowerCase()] ??= decode(a ?? b ?? c ?? "");
  return found;
}

const HIDDEN = new Set(["script", "style", "noscript", "template"]);

/** Separa uma página em etiquetas, dados e texto, numa só passagem: uma página torta não pode prender o ASTRO. */
function split(html: string): { data: string[]; tags: string[]; text: string } {
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const data: string[] = [];
  const tags: string[] = [];
  const text: string[] = [];
  let at = 0;
  for (;;) {
    const open = html.indexOf("<", at);
    text.push(html.slice(at, open < 0 ? undefined : open));
    if (open < 0) break;
    const comment = html.startsWith("<!--", open);
    const close = html.indexOf(comment ? "-->" : ">", open);
    if (close < 0) break;
    at = close + (comment ? 3 : 1);
    if (comment) continue;
    const tag = html.slice(open, at);
    const name = /^<([a-z]+)/.exec(lower.slice(open, open + 12))?.[1];
    if (name && HIDDEN.has(name)) {
      const end = lower.indexOf(`</${name}`, at);
      if (end < 0) break;
      if (name === "script" && /ld\+json/i.test(tag)) data.push(html.slice(at, end));
      at = end;
    } else if (name) tags.push(tag);
  }
  return { data, tags, text: text.join(" ") };
}

export function readPage(html: string): Page {
  const { data, tags, text: visible } = split(html);
  let product: Json | undefined;
  for (const body of data) {
    if (product) break;
    try { product = productIn(JSON.parse(body)); } catch { /* Há sites com dados mal escritos: tenta-se o resto da página. */ }
  }
  const offers = product ? offersOf(product) : [];
  const marks = tags.filter((tag) => /(?:property|itemprop|name)\s*=/i.test(tag)).map(attributes);
  const mark = (...names: string[]) => marks.find((one) => names.includes((one["property"] ?? one["itemprop"] ?? one["name"] ?? "").toLowerCase()) && (one["content"] ?? one["href"]));

  const prices = offers.flatMap((offer) => {
    const spec = list(offer["priceSpecification"]).filter(isObject)[0];
    const amount = amountOf(offer["price"] ?? offer["lowPrice"] ?? spec?.["price"]);
    return amount === undefined ? [] : [{ amount, currency: currencyOf(offer["priceCurrency"] ?? spec?.["priceCurrency"]) }];
  });
  const marked = amountOf(mark("product:price:amount", "og:price:amount", "price")?.["content"]);
  const price = prices.sort((a, b) => a.amount - b.amount)[0]
    ?? (marked === undefined ? undefined : { amount: marked, currency: currencyOf(mark("product:price:currency", "og:price:currency", "pricecurrency")?.["content"]) });

  const stock = mark("availability", "product:availability", "og:availability");
  const states = offers.map((offer) => offer["availability"]).concat(stock?.["href"] ?? stock?.["content"]).filter((one) => typeof one === "string")
    .map((one) => one.replace(/^.*\//, "").replace(/[\s_-]/g, "").toLowerCase());
  const inStock = states.length === 0 ? undefined : states.some((one) => ["instock", "limitedavailability", "onlineonly", "instoreonly"].includes(one));

  const text = plain(decode(visible));
  return { ...(price && { price }), ...(inStock !== undefined && { inStock }), readable: text.length >= 100, has: (phrase) => text.includes(plain(phrase)) };
}
