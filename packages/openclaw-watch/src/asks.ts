/** O que a pessoa quer saber já. Procura-se enquanto a resposta se prepara, em vez de esperar que o modelo o peça. */

/** Tira os acentos sem mudar as posições. */
const plain = (text: string) => Array.from(text, (one) => one.normalize("NFD")[0]!.toLowerCase()).join("");
const OF = "(?:sobre|acerca d(?:e|o|a|os|as)|a respeito d(?:e|o|a|os|as)|relacionad[ao]s? (?:com|a|ao|aos|as)|envolvendo|entre|d(?:e|o|a|os|as)|n(?:o|a|os|as)|em|com|para)";
const WHEN = "(?:mais recentes?|recentes?|mais importantes|importantes|principais|ultimas|de hoje|hoje|do dia|de agora|agora|de ultima hora|que ha|que tem|que houver)";
const NEWS = new RegExp(`\\b(?:noticias?|manchetes?|novidades(?= sobre\\b))(?:,? ${WHEN})*(?: (${OF}) |(?=[\\s.,!?]|$))`);
const UPDATE = new RegExp(`\\b(?:(?:me )?(?:atualiz(?:e|a|ar)(?:-me)?|informe|informa|poe-me a par|deixe-me a par|(?:me )?(?:ponha|deixe) a par) (?:sobre|acerca d[eoa]s?|d[aeo]s? situac(?:ao|oes)|da crise|do conflito|da guerra)|(?:o )?que (?:e que )?(?:esta|ta|anda) (?:acontecendo|a acontecer|a passar-se|se passando) (?:com|em|n[oa]s?|entre)|(?:o )?que (?:e que )?(?:aconteceu|houve) (?:hoje |agora |ontem )?(?:com|em|n[oa]s?|entre)|como (?:esta|anda|vai) a (?:situacao|crise|guerra) (?:d|n)[eoa]s?|como (?:esta|anda|vai) (?:o conflito|a guerra) (?:em|entre|d[eoa]s?|n[oa]s?)) `);
const FOLLOW = /\b(?:segu(?:e|ir|ue|indo)|acompanh|todos? os? dias?|todas? as? manhas?|informad|toda manha|sempre|diari|deixar? de|para(?:r)? de|cancel)/;
const AGAIN = /\b(?:noticias?|assuntos?|temas?)(?: \w+)? que (?:eu )?(?:te |lhe |vos )?(?:pedi|falei|disse|perguntei)/;
/** Notícias da própria vida, e não do mundo. */
const OWN = /\b(?:meus?|minhas?|nossos?|nossas?|e-?mails?|astro|casa|pc|computador|voce|calendario|agenda)\b/;
const TAIL = /[\s,]*(?:\b(?:por favor|para mim|pra mim|agora|hoje|ontem|astro|de hoje|neste momento|mais recentes?|recentes?|obrigad[oa]|atualmente|nos ultimos dias|desta semana)\b)[\s,]*$/;
const EMPTY = /^(?:hoje|agora|dia|mundo|o mundo|momento|ultima hora|tudo|geral|mim)?$/;
const MOST_TOPICS = 4;

export interface NewsAsk {
  /** Vazio: as principais do dia, ou os temas que ela segue. */
  readonly topics: readonly string[];
  /** Refere-se às que já tinha pedido. */
  readonly again?: true;
}

const fits = (topic: string) => topic.length >= 2 && topic.length <= 80;

/** Um assunto com as palavras da própria pessoa. "Estados Unidos e de Cuba" procura-se junto e cada um por si. */
function topicsIn(rest: string): string[] {
  let topic = rest.split(/[.!?;\n]/)[0]!.trim();
  topic = topic.slice(topic.length - plain(topic).replace(/^(?:a |as |o |os )?(?:(?:situac(?:ao|oes)|tema|assunto|noticias?|crise|que se passa) (?:d[eoa]s?|em|n[oa]s?|entre|com|sobre) )?(?:os? |as? )?/, "").length);
  for (let end = TAIL.exec(plain(topic)); end; end = TAIL.exec(plain(topic))) topic = topic.slice(0, end.index);
  topic = topic.replace(/[\s,:]+$/, "");
  if (!fits(topic) || EMPTY.test(plain(topic))) return [];
  const parts = topic.split(/\s*,\s*|\s+e\s+/i).map((part) => part.replace(/^(?:e\s+)?(?:(?:sobre|d[eoa]s?|n[oa]s?|os?|as?|em)\s+)+/i, "").trim());
  const several = parts.length > 1 && parts.length < MOST_TOPICS && parts.every((part) => part.length > 2);
  return several ? [parts.join(" "), ...parts] : [topic];
}

export function newsAsk(message: string): NewsAsk | undefined {
  const text = message.normalize("NFC").replace(/\s+/g, " ").trim();
  const flat = plain(text);
  if (flat.length !== text.length || text.length > 300 || FOLLOW.test(flat)) return undefined;
  if (AGAIN.test(flat)) return { topics: [], again: true };
  const update = UPDATE.exec(flat);
  const found = update ?? NEWS.exec(flat);
  if (!found || OWN.test(flat.slice(found.index).replace(/\bpara mim\b/, ""))) return undefined;
  const topics = update || found[1] ? topicsIn(text.slice(found.index + found[0].length)) : [];
  // "O que aconteceu com" sem assunto não é um pedido de notícias.
  return update && topics.length === 0 ? undefined : { topics };
}

const SEARCH = /\b(?:pesquis(?:e|a|ar|ue)|(?:procur|busc)(?:a|ar)(?= (?:n[ao] (?:internet|web|google|net)))|(?:procure|busque)(?= n[ao] (?:internet|web|google|net))|da uma (?:olhada|pesquisada) na (?:internet|web|net))(?: (?:para mim|pra mim|ai|la|na (?:internet|web|net)|no google|por favor))*[ ,:]+(?:(?:sobre|por|acerca d[eoa]s?) )?(.+)$/;
const FACT = /^(?:astro[, ]+)?(?:e )?(?:quanto (?:custa|custam)|(?:a )?quanto (?:esta|ta) (?:o|a) (?:dolar|euro|libra|real|bitcoin|ouro|gasolina|gasoleo|diesel)|(?:a )?que horas (?:abre|fecha|joga|comeca o jogo)|qual (?:e )?(?:o preco|a cotacao|o resultado|o placar)|quem (?:ganhou|venceu)|a? ?cotacao d|resultado d|quanto (?:foi|ficou|esta) o jogo|quando (?:joga|estreia|lanca|sai) )/;
/** Um agente trata disto, ou lê uma página. */
const DEEP = /\b(?:a fundo|aprofund|minutos?|horas de|compar|relatorio|agente|link|https?|www|detalhad|documento|pdf|arquivo|ficheiro)/;
/** O que sai para fora não leva dados da pessoa nem de quem lhe é próximo. */
const PERSONAL = /\b(?:meus?|minhas?|nossos?|nossas?|comigo|e-?mails?|senha|telefone|telemovel de|morada|endereco|nif|cpf|conta|saldo|doenca|sintoma|remedio|medicamento|filh[oa]|espos[oa]|marido|mulher|namorad[oa]|vizinh[oa]|chefe|amig[oa]|prim[oa]|tio|tia|irma|irmao|mae|pai|casa|luz|memoria|calendario|agenda)\b|@|\d[\d .-]{6,}/;

/** O que procurar na internet, com as palavras da pessoa, ou nada se o pedido não é simples ou tem dados pessoais. */
export function searchAsk(message: string): string | undefined {
  const text = message.normalize("NFC").replace(/\s+/g, " ").trim();
  const flat = plain(text);
  if (flat.length !== text.length || text.length > 200 || DEEP.test(flat) || PERSONAL.test(flat)) return undefined;
  const asked = SEARCH.exec(flat)?.[1];
  const query = (asked ? text.slice(text.length - asked.length) : FACT.test(flat) ? text.replace(/^astro[, ]+/i, "") : "").replace(/[\s.!?]+$/, "");
  return query.length >= 4 ? query : undefined;
}

const MARKS = /<<<[^>]*>>>|^Source: .*$|^---$/gm;
const clean = (value: unknown, most: number) => String(value ?? "").replace(MARKS, " ").replace(/[\p{Cc}\p{Cf}<>]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most);

/** Os primeiros resultados, curtos: a pesquisa devolve 31 mil letras, e o modelo demora a lê-las. */
export function searchLines(result: Readonly<Record<string, unknown>>): Array<{ title: string; url: string; text: string }> {
  const rows = Array.isArray(result["results"]) ? result["results"] as Array<Record<string, unknown>> : [];
  return rows.slice(0, 5).map((row) => ({
    title: clean(row["title"], 150), url: clean(row["url"], 300),
    text: clean(Array.isArray(row["excerpts"]) ? row["excerpts"].join(" ") : row["description"] ?? row["snippet"] ?? row["content"], 700),
  })).filter((row) => row.url.startsWith("https://") && row.text !== "");
}

const COUNTRIES: Readonly<Record<string, string>> = { "Europe/Lisbon": "Portugal", "Atlantic/Madeira": "Portugal", "Atlantic/Azores": "Portugal", "America/Sao_Paulo": "Brasil" };
/** O país onde a pessoa está, pelo fuso horário do ASTRO. */
export const countryOf = (zone: string) => COUNTRIES[zone];
/** Muda de país para país: preços, lojas e horários. */
const LOCAL = /\b(?:prec[oa]s?|custa|custam|quanto|compr\w+|loja\w*|promoc\w+|desconto\w*|barat[oa]s?|melhor(?:es)?|horarios?|que horas|abre|fecha|abert[oa]s?|gasolina|gasoleo|combustive\w*|farmacias?|supermercado\w*|entregas?|feriados?|impostos?|salario|cotacao)\b/;
const PLACES = (() => {
  const names = new Intl.DisplayNames("pt", { type: "region", fallback: "none" });
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  const all = letters.flatMap((one) => letters.map((two) => names.of(one + two))).filter((name) => name !== undefined).map(plain).filter((name) => /^[a-z -]{4,}$/.test(name));
  return new RegExp(`\\b(?:${[...new Set(all), "eua", "inglaterra", "escocia", "europa", "mundo", "portugues[ae]?s?", "brasileir[oa]s?", "em (?:reais|dolares|libras)"].join("|")})\\b`);
})();
/** Depois de "em" ou "no" com maiúscula vem quase sempre um lugar, que já diz onde é. */
const PLACE = /\s(?:em|no|na|nos|nas)\s+\p{Lu}/u;

/** Sem outro lugar no pedido, procura-se no país da pessoa: o ASTRO fala como no Brasil, mas ela pode não viver lá. */
export function inCountry(query: string, country: string | undefined): string {
  const flat = plain(query.normalize("NFC"));
  return country === undefined || !LOCAL.test(flat) || PLACES.test(flat) || PLACE.test(query) ? query : `${query} ${country}`;
}
