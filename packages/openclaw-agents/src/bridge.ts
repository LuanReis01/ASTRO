/** Um projeto de que vale a pena falar de manhã: pelo prazo, ou por estar parado. */
export interface DueProject { readonly name: string; readonly next?: string; readonly due?: string; readonly late?: true; readonly quiet_days?: number }
/** As tarefas com prazo até um dia, para o resumo da manhã. */
export interface Due {
  readonly tasks: ReadonlyArray<{ readonly title: string; readonly project?: string; readonly due: string; readonly late?: true }>;
  /** Quantas ficaram de fora. */
  readonly more: number;
  readonly projects?: readonly DueProject[];
}
/** `date` é um dia no formato AAAA-MM-DD, na hora local. */
export type ReadDue = (date: string) => Promise<Due>;

/** Cada plugin leva a sua cópia deste módulo, por isso a função fica no processo e não no módulo. */
const KEY = Symbol.for("astro.agents.due");
const shared = globalThis as { [KEY]?: ReadDue | undefined };

export function offerDue(read: ReadDue | undefined): void { shared[KEY] = read; }

/** Nada, se o plugin dos agentes não estiver a correr. */
export async function askDue(date: string): Promise<Due | undefined> { return shared[KEY]?.(date); }
