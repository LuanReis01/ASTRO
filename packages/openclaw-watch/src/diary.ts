import type { Deed } from "@astro/policy";
import type { Pool } from "pg";

export type Period = "today" | "yesterday" | "night";
export interface Line extends Deed { readonly at: number; readonly clock: string }

const KEEP_DAYS = 90;
const MOST_READ = 200;
/** Numa resposta falada, mais do que isto já ninguém ouve. */
const MOST_TOLD = 12;

/** O que o ASTRO fez, fora do registo do servidor: aqui há nomes e textos da pessoa. */
export class Diary {
  readonly #pool: Pool;
  readonly #zone: string;
  constructor(pool: Pool, zone: string) { this.#pool = pool; this.#zone = zone; }

  async note({ kind, what }: Deed): Promise<void> {
    const text = what.replace(/\s+/g, " ").trim().slice(0, 300);
    if (!text) return;
    await this.#pool.query("with old as (delete from memory.diary where at < now() - make_interval(days => $3)) insert into memory.diary (kind, what) values ($1, $2)", [kind, text, KEEP_DAYS]);
  }

  /** `night`: desde as 22h do dia anterior ou, à noite, desde as de hoje. Do mais antigo para o mais recente. */
  async read(period: Period, now = new Date()): Promise<Line[]> {
    const { rows } = await this.#pool.query<{ at: Date; clock: string; kind: Deed["kind"]; what: string }>(
      `with day as (select date_trunc('day', $1::timestamptz at time zone $2) as start, $1::timestamptz at time zone $2 as local),
       span as (select case $3 when 'yesterday' then start - interval '1 day' when 'night' then case when local >= start + interval '22 hours' then start else start - interval '1 day' end + interval '22 hours' else start end as since,
         case $3 when 'yesterday' then start else local end as until from day)
       select * from (select at, to_char(at at time zone $2, 'HH24:MI') as clock, kind, what, id from memory.diary, span
         where at >= since at time zone $2 and at <= until at time zone $2 order by at desc, id desc limit $4) t order by at, id`, [now, this.#zone, period, MOST_READ]);
    return rows.map(({ at, clock, kind, what }) => ({ at: at.getTime(), clock, kind, what }));
  }
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const WHEN: ReadonlyArray<readonly [Period, string]> = [
  ["night", "enquanto (?:eu )?(?:dormia|dormi|estava (?:a dormir|dormindo)|estive a dormir)|(?:de|durante a|esta|nesta|essa) (?:noite|madrugada)"],
  ["yesterday", "ontem"],
  ["today", "hoje|(?:durante )?o dia todo|enquanto (?:eu )?(?:estive|estava) (?:fora|ausente|no trabalho)|na minha ausencia"],
];
const DID = "(?:fez|fizeste|voce fez|tu fizeste|andou fazendo|andaste a fazer|esteve fazendo|estiveste a fazer)";
const ASKED = WHEN.map(([period, when]) => [period, new RegExp(
  `^(?:(?:ei |oi )?astro )?(?:me (?:diz|diga|conta|conte|mostra|mostre) |diz me |conta me )?(?:(?:e )?(?:o )?que (?:e )?(?:que )?${DID} (?:${when})|(?:${when}) (?:o )?que (?:e )?(?:que )?${DID}|(?:mostra |mostre |qual e )?(?:o )?(?:seu |teu )?(?:diario|registro de atividades|registo de atividades) (?:de )?(?:${when}))(?: astro| por favor)*$`)] as const);

/** A pessoa pergunta o que o ASTRO fez, e mais nada. Sem dizer quando, pode ser sobre a última resposta: fica para o modelo. */
export function asksDiary(message: string): Period | undefined {
  if (message.length > 100 || message.trimStart().startsWith("/")) return undefined;
  const said = plain(message);
  return ASKED.find(([, pattern]) => pattern.test(said))?.[0];
}

const TITLES: Readonly<Record<Period, readonly [some: string, none: string]>> = {
  today: ["Isto é o que eu fiz hoje, senhor", "Hoje ainda não mudei nada nem precisei de avisar de nada, senhor."],
  yesterday: ["Isto é o que eu fiz ontem, senhor", "Ontem não mudei nada nem precisei de avisar de nada, senhor."],
  night: ["Isto é o que eu fiz durante a noite, senhor", "Durante a noite não mudei nada nem precisei de avisar de nada, senhor."],
};

/** Um aviso pode trazer palavras de outra pessoa: não fazem links nem imagens. */
const safe = (text: string) => text.replace(/[[\]<>`]+/g, " ").replace(/\s+/g, " ").trim();

export function diaryReply(period: Period, lines: readonly Line[]): string {
  const [some, none] = TITLES[period];
  if (!lines.length) return none;
  const list = (kind: Deed["kind"], title: string) => {
    const all = lines.filter((line) => line.kind === kind);
    if (!all.length) return [];
    const left = all.length - MOST_TOLD;
    return [title, ...all.slice(-MOST_TOLD).map(({ clock, what }) => `- ${clock}: ${safe(what)}`), ...(left > 0 ? [`- E mais ${left} antes. A lista toda está na página, em Estado.`] : [])];
  };
  const actions = list("action", `${some}:`);
  const notices = list("notice", actions.length ? "\nE avisei:" : `${some}. Só avisei:`);
  return [...actions, ...notices].join("\n");
}
