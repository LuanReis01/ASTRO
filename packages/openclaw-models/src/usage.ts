import type { Pause } from "./bridge.ts";

const MIN = 60_000;

/** Uma das janelas do plano. As duas são partilhadas com o que a pessoa faz no Claude. */
export interface Window { readonly used: number; readonly resetsAt: number }
export interface Reading {
  readonly at: number;
  readonly hours?: Window;
  readonly week?: Window;
  /** O plano acabou e o Claude está a gastar créditos pagos à parte. */
  readonly paying: boolean;
}

/** O que o Claude Code escreve sobre o plano depois de cada resposta. Nada, se não disser nada. */
export function readingOf(output: string, at: number): Reading | undefined {
  for (const line of output.split("\n").reverse()) {
    if (!line.includes('"rate_limit_event"')) continue;
    let info: { isUsingOverage?: unknown; unifiedWindows?: Record<string, { utilization?: unknown; resetsAt?: unknown } | undefined> } | undefined;
    try { info = (JSON.parse(line) as { rate_limit_info?: typeof info }).rate_limit_info; } catch { continue; }
    const window = (name: string): Window | undefined => {
      const { utilization, resetsAt } = info?.unifiedWindows?.[name] ?? {};
      return typeof utilization === "number" && typeof resetsAt === "number" ? { used: Math.round(utilization * 100), resetsAt: resetsAt * 1000 } : undefined;
    };
    const [hours, week] = [window("five_hour"), window("seven_day")];
    if (hours || week) return { at, ...(hours && { hours }), ...(week && { week }), paying: info?.isUsingOverage === true };
  }
  return undefined;
}

export interface Usage { readonly input?: number | undefined; readonly output?: number | undefined; readonly cacheRead?: number | undefined; readonly cacheWrite?: number | undefined }

/**
 * Tudo em tokens de entrada, com as proporções da tabela de preços da Anthropic: escrever custa cinco vezes mais,
 * guardar em cache por uma hora duas vezes, e reler da cache um décimo. Serve para comparar trabalhos, não é uma conta.
 */
export const weigh = ({ input = 0, output = 0, cacheRead = 0, cacheWrite = 0 }: Usage) => Math.round(input + 5 * output + 0.1 * cacheRead + 2 * cacheWrite);

/** O que se gastou num dia: respostas do Claude, quanto pesaram, e a parte dos trabalhos em segundo plano. */
export interface Day { readonly runs: number; readonly all: number; readonly background: number }
const NOTHING: Day = { runs: 0, all: 0, background: 0 };

export interface Shelf {
  lookup(day: string): Promise<Day | undefined>;
  register(day: string, spent: Day): Promise<void>;
}

export interface Limits {
  /** A partir de que percentagem de cada janela o segundo plano para: o resto fica para a pessoa. */
  readonly hours: number;
  readonly week: number;
  /** O máximo por dia do segundo plano, em tokens equivalentes. */
  readonly day: number;
}

/** Uma leitura gasta uns 1 400 tokens do modelo mais leve. */
const FRESH_MS = 10 * MIN;
const MOST_SESSIONS = 100;

export interface PlanOptions {
  read(): Promise<Reading | undefined>;
  readonly limits: Limits;
  readonly shelf: Shelf;
  dayOf(now: number): string;
  now?(): number;
}

/** Quanto resta do plano e quanto o ASTRO já gastou, para o que corre sozinho não deixar a pessoa sem Claude. */
export function createPlan({ read, limits, shelf, dayOf, now = Date.now }: PlanOptions) {
  let reading: Reading | undefined;
  let tried = -Infinity;
  let going: Promise<void> | undefined;
  let day = "";
  let spent = NOTHING;
  const sessions = new Map<string, number>();

  const load = async () => {
    const current = dayOf(now());
    if (current === day) return;
    const saved = await shelf.lookup(current).catch(() => undefined);
    // Outra resposta pode ter chegado aqui primeiro, e já ter contado.
    if (current !== day) [day, spent] = [current, saved ?? NOTHING];
  };
  /** Uma janela que já recomeçou está por usar, mesmo sem se ter voltado a ler. */
  const over = (window: Window | undefined, most: number) => window !== undefined && window.resetsAt > now() && window.used >= most;
  const paused = (): Pause | undefined => {
    if (reading?.paying) return { reason: "paying" };
    if (over(reading?.week, limits.week)) return { reason: "week", until: reading!.week!.resetsAt };
    if (over(reading?.hours, limits.hours)) return { reason: "hours", until: reading!.hours!.resetsAt };
    return dayOf(now()) === day && spent.background >= limits.day ? { reason: "day" } : undefined;
  };
  /** Lê outra vez, se a última leitura já tiver tempo. Sem conseguir, fica a que havia. */
  const refresh = (): Promise<void> => going ??= (async () => {
    if (now() - tried < FRESH_MS) return;
    tried = now();
    reading = await read().catch(() => undefined) ?? reading;
  })().finally(() => { going = undefined; });

  return {
    paused, load, refresh,
    async pause(): Promise<Pause | undefined> {
      await load();
      // Dentro de uma janela o uso não desce: até ela recomeçar não vale a pena gastar outra leitura.
      const known = paused();
      if (known && known.reason !== "paying") return known;
      await refresh();
      return paused();
    },
    async used(sessionKey: string | undefined, usage: Usage, background: boolean): Promise<void> {
      const weight = weigh(usage);
      // Antes de esperar: quem pediu o trabalho pergunta logo a seguir quanto custou.
      if (sessionKey) {
        sessions.set(sessionKey, (sessions.get(sessionKey) ?? 0) + weight);
        if (sessions.size > MOST_SESSIONS) sessions.delete(sessions.keys().next().value!);
      }
      await load();
      spent = { runs: spent.runs + 1, all: spent.all + weight, background: spent.background + (background ? weight : 0) };
      await shelf.register(day, spent).catch(() => undefined);
    },
    spent(sessionKey: string): number {
      const weight = sessions.get(sessionKey) ?? 0;
      sessions.delete(sessionKey);
      return weight;
    },
    /** O que se sabe agora, para o relatório. */
    status: () => {
      const live = (window: Window | undefined) => window && (window.resetsAt > now() ? window : { ...window, used: 0 });
      const [hours, week, pause] = [live(reading?.hours), live(reading?.week), paused()];
      return {
        today: dayOf(now()) === day ? spent : NOTHING,
        ...(reading && { at: reading.at }), ...(hours && { hours }), ...(week && { week }), ...(pause && { pause }),
      };
    },
  };
}
