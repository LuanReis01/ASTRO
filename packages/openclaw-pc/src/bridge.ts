/** O que uma rotina pode fazer no PC: só o que já se faz sem autorização. Ficheiros, tarefas e desligar ficam de fora. */
export const PC_STEPS = ["open", "close", "window", "app_volume", "sound", "lock"] as const;

/** Um passo de uma rotina no PC, com o nome tal como está na lista autorizada. */
export interface PcStep {
  readonly do: "pc";
  readonly action: typeof PC_STEPS[number];
  readonly target?: string;
  readonly place?: string;
  readonly monitor?: number;
  readonly volume?: number;
  readonly media?: string;
}

export interface PcSteps {
  /** Confirma os passos com o PC ligado, para a rotina não falhar só quando já ninguém está a ver. */
  readonly check: (given: ReadonlyArray<Readonly<Record<string, unknown>>>) => Promise<PcStep[]>;
  /** Faz um passo. `opened`: as aplicações que esta rotina já abriu, que podem demorar a aparecer. */
  readonly run: (step: PcStep, opened: ReadonlySet<string>, runId?: string) => Promise<void>;
}

/** Como o plugin da casa mexe no PC. Cada plugin leva a sua cópia deste módulo, por isso fica no processo. */
const KEY = Symbol.for("astro.pc.steps");
const shared = globalThis as { [KEY]?: PcSteps | undefined };

export function offerPcSteps(steps: PcSteps | undefined): void { shared[KEY] = steps; }

export function askPcSteps(): PcSteps {
  const steps = shared[KEY];
  if (!steps) throw new Error("O ASTRO ainda não está ligado a um PC.");
  return steps;
}
