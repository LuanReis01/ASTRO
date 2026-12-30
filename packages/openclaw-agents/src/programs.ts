import type { Pool } from "pg";
import type { Language } from "./box/protocol.ts";
import { keyOf } from "./projects.ts";

export interface Program {
  readonly id: number;
  readonly name: string;
  readonly about: string;
  readonly language: Language;
  readonly code: string;
  readonly example: string;
}
export type NewProgram = Omit<Program, "id">;

export const MOST_CODE = 60_000;
const MOST_EXAMPLE = 500;
const FIELDS = "id, name, about, language, code, example";

/** Os programas guardados, para se usarem outra vez. */
export class Programs {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  /** A última versão de cada um, do mais recente para o mais antigo. */
  async list(): Promise<Program[]> {
    return (await this.#pool.query<Program>(
      `select ${FIELDS} from (select distinct on (key) * from memory.programs order by key, id desc) last order by id desc limit 50`)).rows;
  }

  /** O que tem este nome, ou o único que o contém. */
  async find(name: string): Promise<Program> {
    const wanted = keyOf(name);
    const all = await this.list();
    const like = wanted ? all.filter((one) => keyOf(one.name).includes(wanted)) : [];
    const found = await this.exact(name) ?? (like.length === 1 ? like[0] : undefined);
    if (found) return found;
    const names = (like.length ? like : all).slice(0, 10).map((one) => `"${one.name}"`).join(", ");
    throw new Error(like.length ? `Há mais de um programa assim: ${names}. Pergunte qual é.` : names ? `Não há um programa com esse nome. Existem: ${names}.` : "Ainda não há programas guardados.");
  }

  async exact(name: string): Promise<Program | undefined> {
    return (await this.#pool.query<Program>(`select ${FIELDS} from memory.programs where key = $1 order by id desc limit 1`, [keyOf(name)])).rows[0];
  }

  async save({ name, about, language, code, example }: NewProgram): Promise<number> {
    return (await this.#pool.query<{ id: number }>(
      "insert into memory.programs (name, key, about, language, code, example) values ($1, $2, $3, $4, $5, $6) returning id",
      [name.trim(), keyOf(name), about.slice(0, 6000), language, code, example.replaceAll("\0", "").slice(0, MOST_EXAMPLE)])).rows[0]!.id;
  }

  /** Só para "desfaz isso": a versão anterior volta a valer. */
  async drop(id: number): Promise<void> { await this.#pool.query("delete from memory.programs where id = $1", [id]); }
}
