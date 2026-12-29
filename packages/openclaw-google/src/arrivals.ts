import type { Pool } from "pg";
import { term } from "./brief.ts";
import type { Mail, Summary } from "./mail.ts";
import { plain, senderOf } from "./triage.ts";

const MOST_WATCHES = 20;
/** De uma vez. Se chegarem mais num minuto, o aviso diz que há outros. */
const MOST_MAILS = 10;
/** Um e-mail pode aparecer na pesquisa do Gmail algum tempo depois de chegar. */
const OVERLAP_MS = 10 * 60_000;

export interface Wanted {
  /** Um nome ou um endereço. */
  readonly sender?: string | undefined;
  /** Palavras do assunto. */
  readonly about?: string | undefined;
  /** Avisar sempre, e não só do primeiro. */
  readonly always: boolean;
}
export interface MailWatch extends Wanted { readonly id: number; readonly createdAt: Date; readonly checkedAt: Date }

interface Row { id: string; sender: string | null; about: string | null; always: boolean; created_at: Date; checked_at: Date }
const watchOf = ({ id, sender, about, always, created_at, checked_at }: Row): MailWatch =>
  ({ id: Number(id), sender: sender ?? undefined, about: about ?? undefined, always, createdAt: created_at, checkedAt: checked_at });

/** Só procura por quem escreveu e pelo assunto: aspas e dois pontos mudavam a pesquisa. */
export function queryOf({ sender, about }: Pick<Wanted, "sender" | "about">): string {
  return [sender && `from:"${term(sender)}"`, about && `subject:"${term(about)}"`, "-from:me"].filter(Boolean).join(" ");
}

export const labelOf = ({ sender, about }: Pick<Wanted, "sender" | "about">) => [sender && `de "${sender}"`, about && `sobre "${about}"`].filter(Boolean).join(" ");

export function wantedOf({ from, about, always }: { from?: unknown; about?: unknown; always?: unknown }): Wanted {
  const clean = (value: unknown) => {
    if (value === undefined || value === "") return undefined;
    const text = typeof value === "string" ? term(value) : "";
    if (!/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(text)) throw new Error("from e about precisam de pelo menos duas letras.");
    return text;
  };
  const wanted = { sender: clean(from), about: clean(about), always: always === true };
  if (!wanted.sender && !wanted.about) throw new Error("Falta from, com quem escreve, ou about, com palavras do assunto.");
  return wanted;
}

export class MailWatches {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async active(): Promise<MailWatch[]> {
    return (await this.#pool.query<Row>("select * from memory.mail_watches where ended_at is null order by id")).rows.map(watchOf);
  }

  /** Pedir o mesmo outra vez só muda se é sempre ou uma vez. */
  async add({ sender, about, always }: Wanted): Promise<{ id: number; isNew: boolean }> {
    if ((await this.active()).length >= MOST_WATCHES) throw new Error(`Já há ${MOST_WATCHES} avisos de e-mail ligados. É preciso parar um primeiro.`);
    const { rows } = await this.#pool.query<{ id: string; is_new: boolean }>(
      `insert into memory.mail_watches (sender, about, always) values ($1, $2, $3)
       on conflict (lower(coalesce(sender, '')), lower(coalesce(about, ''))) where ended_at is null do update set always = excluded.always
       returning id, xmax = 0 as is_new`, [sender ?? null, about ?? null, always]);
    return { id: Number(rows[0]!.id), isNew: rows[0]!.is_new };
  }

  async remove(id: number): Promise<MailWatch | undefined> {
    const { rows } = await this.#pool.query<Row>("update memory.mail_watches set ended_at = now() where id = $1 and ended_at is null returning *", [id]);
    return rows[0] && watchOf(rows[0]);
  }

  /** Volta a avisar, a partir de agora. */
  async restore(id: number): Promise<boolean> {
    return (await this.#pool.query("update memory.mail_watches set ended_at = null, created_at = now(), checked_at = now() where id = $1 and ended_at is not null", [id])).rowCount === 1;
  }

  async untold(id: number, mailIds: readonly string[]): Promise<string[]> {
    const { rows } = await this.#pool.query<{ mail_id: string }>("select mail_id from memory.mail_watch_told where watch_id = $1 and mail_id = any($2)", [id, mailIds]);
    const told = new Set(rows.map(({ mail_id }) => mail_id));
    return mailIds.filter((mailId) => !told.has(mailId));
  }

  /** Tudo de uma vez: uma falha a meio não pode dar por avisado o que não se avisou. */
  async told(id: number, mailIds: readonly string[], checkedAt: Date): Promise<void> {
    await this.#pool.query(
      `with old as (delete from memory.mail_watch_told where watch_id = $1 and told_at < $3::timestamptz - interval '1 day'),
         new as (insert into memory.mail_watch_told (watch_id, mail_id) select $1, unnest($2::text[]) on conflict do nothing)
       update memory.mail_watches set checked_at = $3, ended_at = case when not always and cardinality($2::text[]) > 0 then coalesce(ended_at, now()) else ended_at end
       where id = $1`, [id, mailIds, checkedAt]);
  }
}

export interface Arrival { readonly watch: MailWatch; readonly mails: readonly Summary[]; readonly more: boolean }

/** O que chegou desde a última vez, e depois do pedido. */
export async function arrivalsOf(watch: MailWatch, watches: MailWatches, mail: Mail, signal: AbortSignal): Promise<Arrival> {
  const since = new Date(Math.max(watch.createdAt.getTime(), watch.checkedAt.getTime() - OVERLAP_MS));
  // O Gmail conta em segundos: o instante exato confirma-se em cada e-mail.
  const { ids, more } = await mail.find(`${queryOf(watch)} after:${Math.floor(since.getTime() / 1000) - 1}`, MOST_MAILS, signal);
  const fresh = await Promise.all((await watches.untold(watch.id, ids)).map((id) => mail.summary(id, signal)));
  return { watch, more, mails: fresh.filter(({ received }) => received >= since).map(({ summary }) => summary).reverse() };
}

const ADDRESS = /<([^<>\s]+@[^<>\s]+)>\s*$/;

/** Remetente e assunto são texto de estranhos: ficam na conversa para a pessoa ler, e o modelo não os vê. */
export function lineOf({ from, subject }: Summary): string {
  const address = ADDRESS.exec(from)?.[1];
  // O nome é o que quem escreveu quiser. O endereço ajuda a ver se é mesmo essa pessoa.
  return `📬 **Chegou um e-mail de ${senderOf(from)}**${address ? ` (${plain(address)})` : ""}\n\n${plain(subject)}`;
}

/** No telemóvel só vai quem escreveu: o aviso aparece no ecrã bloqueado. */
export function alertOf(mails: readonly Summary[], more: boolean) {
  const names = [...new Set(mails.map(({ from }) => senderOf(from).slice(0, 60)))];
  const who = names.length > 3 ? `${names.slice(0, 3).join(", ")} e outros` : new Intl.ListFormat("pt-BR").format(names);
  const title = mails.length === 1 && !more ? "Chegou um e-mail" : "Chegaram e-mails";
  return { title, text: `De ${who}`, spoken: `${title} de ${who}.` };
}
