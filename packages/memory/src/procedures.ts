import type { Pool } from "pg";

export interface Procedure {
  readonly name: string;
  /** Em que pedidos se usa. */
  readonly useWhen: string;
  readonly steps: string;
}

/** A lista vai em todas as mensagens, por isso tem de ser curta. */
const MOST = 50;
const COLUMNS = `name, use_when as "useWhen", steps`;

const keyOf = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function checked(value: string, what: string, least: number, most: number): string {
  const text = value.normalize("NFC").trim();
  if (text.length < least || text.length > most) throw new Error(`${what} tem de ter entre ${least} e ${most} caracteres.`);
  return text;
}

/** Procedimentos: como a pessoa quer que uma coisa seja feita, passo a passo. */
export class Procedures {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async list(): Promise<Procedure[]> {
    return (await this.#pool.query<Procedure>(`select ${COLUMNS} from memory.procedures order by name`)).rows;
  }

  async get(name: string): Promise<Procedure | undefined> {
    return (await this.#pool.query<Procedure>(`select ${COLUMNS} from memory.procedures where key = $1`, [keyOf(name)])).rows[0];
  }

  /** Cria, ou troca o que tem o mesmo nome. Devolve a versão anterior, se havia. */
  async save(input: Procedure): Promise<Procedure | undefined> {
    const name = checked(input.name, "O nome", 3, 80);
    const useWhen = checked(input.useWhen, "Quando usar", 1, 300);
    const steps = checked(input.steps, "Os passos", 1, 4000);
    const key = keyOf(name);
    if (key.length < 3) throw new Error("O nome tem de ter letras ou números.");
    const previous = await this.get(name);
    if (!previous && (await this.list()).length >= MOST) throw new Error(`Já há ${MOST} procedimentos. Apague um que já não use.`);
    await this.#pool.query(
      `insert into memory.procedures (name, key, use_when, steps) values ($1, $2, $3, $4)
       on conflict (key) do update set name = $1, use_when = $3, steps = $4, updated_at = now()`, [name, key, useWhen, steps]);
    return previous;
  }

  async forget(name: string): Promise<boolean> {
    return (await this.#pool.query("delete from memory.procedures where key = $1", [keyOf(name)])).rowCount === 1;
  }
}

/** O nome aparece na mensagem, inteiro? */
export const mentions = (message: string, name: string): boolean => ` ${keyOf(message)} `.includes(` ${keyOf(name)} `);
