import type { Pool, PoolClient } from "pg";
import type { Due } from "./bridge.ts";

export type Status = "open" | "done" | "dropped";

export interface Task {
  readonly id: number;
  readonly title: string;
  readonly project: string | null;
  readonly notes: string | null;
  /** AAAA-MM-DD. */
  readonly due: string | null;
  readonly status: Status;
}

export interface NewTask {
  readonly title: string;
  readonly project?: string | null;
  readonly notes?: string | null;
  readonly due?: string | null;
}
export type Change = Partial<NewTask> & { readonly id: number; readonly status?: Status };

/** Limite contra um pedido em ciclo. */
const MOST_OPEN = 500;
const MOST_LISTED = 100;
const MOST_DUE = 10;
const FIELDS = "id, title, project, notes, to_char(due, 'YYYY-MM-DD') as due, status";

/** Vazio quer dizer "sem": é assim que um modelo limpa um campo. */
const clean = (text: string | null | undefined) => text?.trim() || null;

/** O dono lê estas mensagens através do ASTRO. */
const readable = (error: unknown): unknown => {
  const { code } = error as { code?: string };
  if (code === "23505") return new Error("Já existe uma tarefa aberta com esse título nesse projeto.");
  if (code === "23514") return new Error("Título até 200 letras, projeto até 80 e notas até 2000. O título não pode ficar vazio.");
  return error;
};

export class Tasks {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async list(options: { readonly project?: string | undefined; readonly status?: Status | undefined } = {}): Promise<{ tasks: Task[]; more: number }> {
    const { rows } = await this.#pool.query<Task & { total: number }>(
      `select ${FIELDS}, count(*) over ()::int as total from memory.tasks t
       where status = $1 and ($2::text is null or lower(project) = lower($2))
       order by case when $1 = 'open' then t.due end nulls last, case when $1 <> 'open' then updated_at end desc, id limit $3`,
      [options.status ?? "open", clean(options.project), MOST_LISTED]);
    return { tasks: rows.map(({ total: _, ...task }) => task), more: Math.max(0, (rows[0]?.total ?? 0) - rows.length) };
  }

  /** As abertas com prazo nesse dia ou já passado, para o resumo da manhã. As desse dia vêm primeiro. */
  async due(date: string): Promise<Due> {
    const { rows } = await this.#pool.query<Task & { due: string; total: number }>(
      `select ${FIELDS}, count(*) over ()::int as total from memory.tasks t
       where status = 'open' and t.due <= $1 order by t.due desc, id limit $2`, [date, MOST_DUE]);
    return {
      tasks: rows.map(({ title, project, due }) => ({ title, ...(project && { project }), due, ...(due < date && { late: true as const }) })),
      more: Math.max(0, (rows[0]?.total ?? 0) - rows.length),
    };
  }

  /** Acrescenta todas ou nenhuma. As que já estão abertas devolvem-se como estão. */
  async add(tasks: readonly NewTask[]): Promise<{ added: Task[]; existing: Task[] }> {
    return this.#together(async (client) => {
      const added: Task[] = [];
      const existing: Task[] = [];
      for (const task of tasks) {
        const values = [clean(task.title), clean(task.project)];
        const { rows } = await client.query<Task>(
          `insert into memory.tasks (title, project, notes, due) values (coalesce($1, ''), $2, $3, $4)
           on conflict (lower(title), lower(coalesce(project, ''))) where status = 'open' do nothing returning ${FIELDS}`,
          [...values, clean(task.notes), clean(task.due)]);
        if (rows[0]) added.push(rows[0]);
        else existing.push((await client.query<Task>(
          `select ${FIELDS} from memory.tasks where status = 'open' and lower(title) = lower($1) and lower(coalesce(project, '')) = lower(coalesce($2, ''))`, values)).rows[0]!);
      }
      const { rows: [count] } = await client.query<{ open: number }>("select count(*)::int as open from memory.tasks where status = 'open'");
      if (added.length > 0 && count!.open > MOST_OPEN) throw new Error(`Há mais de ${MOST_OPEN} tarefas abertas. Conclua ou ponha algumas de parte primeiro.`);
      return { added, existing };
    });
  }

  /** Muda só os campos dados, em todas as tarefas ou em nenhuma. `before` recebe cada uma como estava. */
  async update(changes: readonly Change[], before?: (task: Task) => void): Promise<Task[]> {
    return this.#together(async (client) => {
      const changed: Task[] = [];
      for (const change of changes) {
        const fields = (["title", "project", "notes", "due", "status"] as const).filter((field) => change[field] !== undefined);
        if (fields.length === 0) throw new Error(`Falta dizer o que muda na tarefa ${change.id}.`);
        const { rows: [old] } = before ? await client.query<Task>(`select ${FIELDS} from memory.tasks where id = $1 for update`, [change.id]) : { rows: [] };
        const { rows } = await client.query<Task>(
          `update memory.tasks set ${fields.map((field, i) => `${field} = $${i + 2}`).join(", ")}, updated_at = now() where id = $1 returning ${FIELDS}`,
          [change.id, ...fields.map((field) => (field === "title" ? change.title?.trim() ?? "" : clean(change[field])))]);
        if (!rows[0]) throw new Error(`Não existe a tarefa ${change.id}. Consulte a lista de novo.`);
        changed.push(rows[0]);
        if (old) before?.(old);
      }
      return changed;
    });
  }

  async #together<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.#pool.connect();
    try {
      await client.query("begin");
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw readable(error);
    } finally {
      client.release();
    }
  }
}
