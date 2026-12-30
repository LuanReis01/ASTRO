import type { Pool } from "pg";
import type { Page } from "./page.ts";

export type Wanted = "price_below" | "in_stock" | "text_appears";
export interface Watch {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly wanted: Wanted;
  readonly price: number | null;
  readonly currency: string | null;
  readonly phrase: string | null;
  readonly sessionKey: string;
  readonly lastPrice: number | null;
  readonly readAt: Date | null;
  readonly failingSince: Date | null;
  readonly ended: "hit" | "expired" | "unreadable" | null;
  readonly endedAt: Date | null;
}
export type NewWatch = Pick<Watch, "label" | "url" | "wanted" | "price" | "currency" | "phrase" | "sessionKey">;

const MAX_ACTIVE = 20;
const EVERY_MINUTES = 60;
const FIELDS = `id, label, url, wanted, price::float8 as price, currency, phrase, session_key as "sessionKey", last_price::float8 as "lastPrice",
  read_at as "readAt", failing_since as "failingSince", ended, ended_at as "endedAt"`;

/** Se já aconteceu. Lança quando a página não traz o que é preciso para saber. */
export function isMet({ wanted, price, currency, phrase }: Pick<Watch, "wanted" | "price" | "currency" | "phrase">, page: Page): boolean {
  if (wanted === "text_appears") {
    if (page.has(phrase!)) return true;
    if (!page.readable) throw new Error("a página vem quase vazia quando não é aberta num navegador");
    return false;
  }
  if (wanted === "in_stock") {
    if (page.inStock === undefined) throw new Error("a página não diz se há em estoque");
    return page.inStock;
  }
  if (!page.price) throw new Error("a página não traz um preço que eu consiga ler");
  if (currency && page.price.currency && currency !== page.price.currency) throw new Error("a moeda mudou");
  return page.price.amount < price!;
}

export class Watches {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async add(watch: NewWatch, lastPrice: number | undefined): Promise<Watch> {
    const { rows: [saved] } = await this.#pool.query<Watch>(
      `insert into memory.watches (label, url, wanted, price, currency, phrase, session_key, last_price, read_at, next_at)
       select $1, $2, $3, $4, $5, $6, $7, $8, now(), now() + interval '${EVERY_MINUTES} minutes'
       where (select count(*) from memory.watches where next_at is not null) < ${MAX_ACTIVE} returning ${FIELDS}`,
      [watch.label, watch.url, watch.wanted, watch.price, watch.currency, watch.phrase, watch.sessionKey, lastPrice ?? null]);
    if (!saved) throw new Error(`Já há ${MAX_ACTIVE} páginas vigiadas. Tire uma antes de juntar outra.`);
    return saved;
  }

  async active(): Promise<Watch[]> {
    return (await this.#pool.query<Watch>(`select ${FIELDS} from memory.watches where next_at is not null order by created_at`)).rows;
  }

  /** As que terminaram há pouco, para o ASTRO saber do que a pessoa fala quando responde ao aviso. */
  async ended(days: number): Promise<Watch[]> {
    return (await this.#pool.query<Watch>(
      `select ${FIELDS} from memory.watches where ended <> 'removed' and ended_at > now() - make_interval(days => $1) order by ended_at desc limit 10`, [days])).rows;
  }

  /** Volta a vigiar uma que a pessoa mandou parar, e consulta-a já a seguir. */
  async restore(id: string): Promise<boolean> {
    return (await this.#pool.query(
      `update memory.watches set next_at = now(), ended = null, ended_at = null, told_at = null
       where id::text = $1 and ended = 'removed' and (select count(*) from memory.watches where next_at is not null) < ${MAX_ACTIVE}`, [id])).rowCount === 1;
  }

  async remove(id: string): Promise<boolean> {
    return (await this.#pool.query(
      `update memory.watches set next_at = null, ended = 'removed', ended_at = now(), told_at = now()
       where id::text = $1 and next_at is not null`, [id])).rowCount === 1;
  }

  /** A próxima a consultar. Fica logo marcada para daqui a uma hora, com uns minutos ao acaso: uma falha a meio não a repete sem parar. */
  async take(): Promise<Watch | undefined> {
    return (await this.#pool.query<Watch>(
      `update memory.watches set next_at = now() + make_interval(mins => ${EVERY_MINUTES} + (random() * 10)::int)
       where id = (select id from memory.watches where next_at <= now() order by next_at limit 1 for update skip locked)
       returning ${FIELDS}`)).rows[0];
  }

  /** Guarda o que se leu e termina a vigia se já aconteceu, ou se passaram 90 dias. */
  async read(id: string, met: boolean, lastPrice: number | undefined): Promise<void> {
    await this.#pool.query(
      `with result as (select case when $2 then 'hit' when created_at < now() - interval '90 days' then 'expired' end as ended from memory.watches where id = $1)
       update memory.watches w set read_at = now(), failing_since = null, last_price = coalesce($3, last_price), ended = r.ended,
         ended_at = case when r.ended is not null then now() end, next_at = case when r.ended is null then w.next_at end
       from result r where w.id = $1 and w.next_at is not null`, [id, met, lastPrice ?? null]);
  }

  /** Uma página que falha durante três dias deixa de se vigiar, e a pessoa fica a saber. */
  async failed(id: string): Promise<void> {
    await this.#pool.query(
      `with result as (select failing_since < now() - interval '3 days' as over from memory.watches where id = $1)
       update memory.watches w set failing_since = coalesce(failing_since, now()), ended = case when r.over then 'unreadable' end,
         ended_at = case when r.over then now() end, next_at = case when r.over then null else w.next_at end
       from result r where w.id = $1 and w.next_at is not null`, [id]);
  }

  async untold(): Promise<Watch | undefined> {
    return (await this.#pool.query<Watch>(
      `select ${FIELDS} from memory.watches where ended is not null and told_at is null order by ended_at limit 1`)).rows[0];
  }

  async told(id: string): Promise<void> { await this.#pool.query("update memory.watches set told_at = now() where id = $1", [id]); }
}

export const money = (amount: number, currency: string | null | undefined) => {
  try {
    if (currency) return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(amount);
  } catch { /* Uma moeda que não existe: fica só o número. */ }
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(amount);
};

/** O que a pessoa lê e ouve quando uma vigia termina. */
export function newsOf({ label, wanted, ended, lastPrice, currency }: Watch): string {
  if (ended === "expired") return `${label}: vigiei por 90 dias e não aconteceu. Parei de vigiar.`;
  if (ended === "unreadable") return `${label}: há três dias que não consigo ler a página. Parei de vigiar.`;
  if (wanted === "price_below") return `${label}: o preço baixou para ${money(lastPrice!, currency)}.`;
  if (wanted === "in_stock") return `${label}: já está disponível.`;
  return `${label}: apareceu na página o que o senhor esperava.`;
}
