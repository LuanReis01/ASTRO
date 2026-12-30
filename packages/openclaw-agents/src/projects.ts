import type { Pool } from "pg";
import type { DueProject } from "./bridge.ts";

export const STATUSES = ["active", "paused", "done", "dropped"] as const;
export type ProjectStatus = (typeof STATUSES)[number];

export interface Project {
  readonly id: number;
  readonly name: string;
  readonly goal: string | null;
  /** AAAA-MM-DD. */
  readonly due: string | null;
  readonly status: ProjectStatus;
}
/** Um projeto com o que se passa nele. */
export interface Standing extends Project {
  readonly open: number;
  readonly done: number;
  /** A tarefa aberta que vem primeiro: a do prazo mais próximo, ou a mais antiga. */
  readonly next: string | null;
  readonly last: Note | null;
  /** Dias desde a última nota, tarefa ou mudança. */
  readonly quiet: number;
}
export interface Note { readonly at: string; readonly content: string }
export interface Edit { readonly goal?: string | null; readonly due?: string | null; readonly status?: ProjectStatus }

const MOST_ACTIVE = 50;
const MOST_NOTES = 10;
const MOST_TOLD = 3;
/** Quantos dias antes do prazo se fala dele de manhã. Todos os dias cansava. */
const AHEAD = new Set([7, 3, 1, 0]);
const QUIET_DAYS = 14;
const FIELDS = "id, name, goal, to_char(due, 'YYYY-MM-DD') as due, status";

export const keyOf = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const clean = (text: string | null | undefined) => text?.trim() || null;

const readable = (error: unknown): unknown =>
  (error as { code?: string }).code === "23514" ? new Error("Nome até 80 letras, objetivo até 1000 e nota até 1000. O nome e a nota não podem ficar vazios.") : error;

export class Projects {
  readonly #pool: Pool;
  readonly #zone: string;
  constructor(pool: Pool, zone: string) { this.#pool = pool; this.#zone = zone; }

  /** Os que decorrem e os que estão em pausa, ou os já fechados. */
  async list(closed = false): Promise<Standing[]> { return this.#standing(closed ? ["done", "dropped"] : ["active", "paused"]); }

  /** Pelo nome, ou por parte dele se só um servir. */
  async find(name: string): Promise<Project> {
    const { rows } = await this.#pool.query<Project & { key: string }>(`select ${FIELDS}, key from memory.projects order by updated_at desc`);
    const wanted = keyOf(name);
    const like = wanted === "" ? [] : rows.filter(({ key }) => ` ${key} `.includes(` ${wanted} `));
    const found = rows.find(({ key }) => key === wanted) ?? (like.length === 1 ? like[0] : undefined);
    if (!found) {
      const names = (like.length ? like : rows).slice(0, 10).map((one) => `"${one.name}"`).join(", ");
      throw new Error(like.length ? `Há mais de um projeto assim: ${names}. Pergunte qual é.` : names ? `Não existe um projeto com esse nome. Existem: ${names}.` : "Ainda não há projetos.");
    }
    const { key: _, ...project } = found;
    return project;
  }

  async read(name: string): Promise<{ project: Standing; notes: Note[] }> {
    const { id, status } = await this.find(name);
    const project = (await this.#standing([status])).find((one) => one.id === id)!;
    return { project, notes: await this.#notes(id) };
  }

  /** Cria, ou muda só o que se disser. Devolve como estava, se já existia. */
  async save(name: string, edit: Edit): Promise<{ project: Project; before: Project | undefined }> {
    const key = keyOf(name);
    if (!key) throw new Error("O nome do projeto tem de ter letras ou números.");
    const before = (await this.#pool.query<Project>(`select ${FIELDS} from memory.projects where key = $1`, [key])).rows[0];
    if (!before) {
      const { rows: [count] } = await this.#pool.query<{ n: number }>("select count(*)::int as n from memory.projects where status = 'active'");
      if (count!.n >= MOST_ACTIVE) throw new Error(`Já há ${MOST_ACTIVE} projetos a decorrer. Conclua ou ponha algum em pausa primeiro.`);
    }
    const next = { goal: null, due: null, status: "active" as const, ...before, ...edit };
    try {
      const { rows } = await this.#pool.query<Project>(
        `insert into memory.projects (name, key, goal, due, status) values ($1, $2, $3, $4, $5)
         on conflict (key) do update set goal = $3, due = $4, status = $5, updated_at = now() returning ${FIELDS}`,
        [name.trim(), key, clean(next.goal), clean(next.due), next.status]);
      return { project: rows[0]!, before };
    } catch (error) { throw readable(error); }
  }

  async note(project: Project, content: string): Promise<number> {
    try {
      return (await this.#pool.query<{ id: number }>("insert into memory.project_notes (project_id, content) values ($1, $2) returning id", [project.id, content.trim()])).rows[0]!.id;
    } catch (error) { throw readable(error); }
  }

  /** Só para "desfaz isso". */
  async unnote(id: number): Promise<void> { await this.#pool.query("delete from memory.project_notes where id = $1", [id]); }

  /** Os que merecem uma palavra de manhã: o prazo está perto ou passou, ou há semanas que nada se mexe. */
  async due(today: string): Promise<DueProject[]> {
    return (await this.#standing(["active"])).flatMap(({ name, due, next, quiet }): DueProject[] => {
      const left = due === null ? undefined : (Date.parse(due) - Date.parse(today)) / 86_400_000;
      const about = { name, ...(next && { next }) };
      if (left !== undefined && (AHEAD.has(left) || (left < 0 && left % 7 === 0))) return [{ ...about, due: due!, ...(left < 0 && { late: true as const }) }];
      return quiet >= QUIET_DAYS && quiet % 7 === 0 ? [{ ...about, quiet_days: quiet }] : [];
    }).slice(0, MOST_TOLD);
  }

  async #notes(id: number): Promise<Note[]> {
    return (await this.#pool.query<Note>(
      "select to_char(created_at at time zone $2, 'YYYY-MM-DD') as at, content from memory.project_notes where project_id = $1 order by id desc limit $3", [id, this.#zone, MOST_NOTES])).rows;
  }

  async #standing(statuses: readonly ProjectStatus[]): Promise<Standing[]> {
    const [{ rows: projects }, { rows: tasks }] = await Promise.all([
      this.#pool.query<Project & { key: string; note: string | null; noted: string | null; moved: Date }>(
        `select p.id, p.name, p.key, p.goal, to_char(p.due, 'YYYY-MM-DD') as due, p.status, n.content as note,
           to_char(n.created_at at time zone $2, 'YYYY-MM-DD') as noted, greatest(p.updated_at, n.created_at) as moved
         from memory.projects p left join lateral (select content, created_at from memory.project_notes where project_id = p.id order by id desc limit 1) n on true
         where p.status = any($1) order by p.status, p.due nulls last, p.updated_at desc limit 100`, [statuses, this.#zone]),
      this.#pool.query<{ title: string; project: string; status: string; moved: Date }>(
        "select title, project, status, updated_at as moved from memory.tasks where project is not null and status <> 'dropped' order by due nulls last, id"),
    ]);
    const day = (at: Date) => Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: this.#zone, dateStyle: "short" }).format(at));
    return projects.map(({ key, note, noted, moved, ...project }) => {
      const mine = tasks.filter((task) => keyOf(task.project) === key);
      const open = mine.filter(({ status }) => status === "open");
      const latest = new Date(Math.max(moved.getTime(), ...mine.map((task) => task.moved.getTime())));
      return {
        ...project, open: open.length, done: mine.length - open.length, next: open[0]?.title ?? null,
        last: note === null ? null : { at: noted!, content: note }, quiet: Math.max(0, Math.round((day(new Date()) - day(latest)) / 86_400_000)),
      };
    });
  }
}
