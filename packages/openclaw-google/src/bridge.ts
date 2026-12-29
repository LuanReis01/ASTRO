/** O calendário de um dia, para o resumo da manhã. */
export interface Day {
  readonly events: ReadonlyArray<{ readonly title: string; readonly when: string; readonly location?: string | undefined; readonly declined?: true | undefined }>;
  /** A hora a que cada um começa nesse dia, "HH:MM". Nada, se é o dia todo ou já vem de trás. */
  readonly starts?: ReadonlyArray<string | undefined>;
  /** Algum evento foi escrito por outra pessoa. */
  readonly external: boolean;
}
/** `date` é um dia no formato AAAA-MM-DD, na hora local. */
export type ReadDay = (date: string) => Promise<Day>;

/** Cada plugin leva a sua cópia deste módulo, por isso a função fica no processo e não no módulo. */
const KEY = Symbol.for("astro.google.day");
const shared = globalThis as { [KEY]?: ReadDay | undefined };

export function offerDay(read: ReadDay | undefined): void { shared[KEY] = read; }

/** Nada, se a conta Google não estiver ligada. */
export async function askDay(date: string): Promise<Day | undefined> { return shared[KEY]?.(date); }
