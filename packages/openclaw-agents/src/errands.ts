import type { Research, Researches, State } from "./researches.ts";
import { Late } from "./runs.ts";

/** O trabalho de um só agente, que uma pergunta dita em voz alta deixa a correr enquanto a conversa continua. */
export interface Errand {
  readonly tool: "research" | "document" | "debate" | "plan" | "code";
  readonly searches?: readonly string[];
  /** O nome do programa a escrever. */
  readonly name?: string;
}

export interface ErrandsOptions {
  /** Faz o trabalho e devolve o que se escreve na conversa. */
  perform(errand: Errand, one: Research, signal: AbortSignal): Promise<string>;
  resting(): boolean;
  /** Acabou um: é para o contar já. */
  ended(): Promise<void>;
  warn(message: string): void;
}

/** Cada um é um Claude inteiro a correr na VM. */
const MOST_AT_ONCE = 2;
/** O que se lê em voz alta quando acaba. */
const MOST_ALOUD = 400;

export const ALOUD = "Comece o relatório por uma linha “Em voz alta:” com a conclusão em uma ou duas frases curtas, como se conta a alguém numa conversa: sem endereços, listas nem símbolos. Depois, noutro parágrafo, o relatório.";
const LINE = /^[\s*_#>"“]*em voz alta[*_"”]*\s*:[*_\s]*(\S.*?)[*_\s]*$/imu;

/** Separa o que se diz em voz alta do que fica escrito. */
export function splitAloud(report: string): { readonly report: string; readonly aloud?: string } {
  const found = LINE.exec(report.slice(0, 2_000));
  if (!found) return { report };
  const rest = `${report.slice(0, found.index)}${report.slice(found.index + found[0].length)}`.trim();
  const said = found[1]!.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/[*_`#]/g, "").trim();
  if (!/\p{L}/u.test(said)) return { report: rest || report };
  // Uma frase cortada a meio soa a avaria: fica até à última que couber.
  const aloud = said.length <= MOST_ALOUD ? said : /^.*[.!?](?=\s)/su.exec(said.slice(0, MOST_ALOUD))?.[0] ?? `${said.slice(0, MOST_ALOUD - 1)}…`;
  return { report: rest || aloud, aloud };
}

/** Faz os pedidos em segundo plano. Guardam-se na fila dos trabalhos longos, e por isso resistem a um reinício. */
export class Errands {
  readonly #store: Researches;
  readonly #options: ErrandsOptions;
  readonly #active = new Map<number, AbortController>();
  #claiming: Promise<void> = Promise.resolve();

  constructor(store: Researches, options: ErrandsOptions) {
    this.#store = store;
    this.#options = options;
  }

  /** Mudou o que se quer: o que estava a ser feito para, e recomeça se ainda for para fazer. */
  interrupt(id: number): void { this.#active.get(id)?.abort(); }

  /** Começa o que couber da fila. Não espera que acabe. */
  turn(signal: AbortSignal): Promise<void> {
    return this.#claiming = this.#claiming.then(() => this.#claim(signal)).catch((error: unknown) => this.#options.warn(`a fila não se leu: ${String(error)}`));
  }

  async #claim(signal: AbortSignal): Promise<void> {
    while (!signal.aborted && !this.#options.resting() && this.#active.size < MOST_AT_ONCE) {
      const one = await this.#store.nextErrand([...this.#active.keys()]);
      if (!one) return;
      this.#active.set(one.id, new AbortController());
      void this.#pursue(one.id, signal).catch((error: unknown) => this.#options.warn(`o pedido ${one.id} parou: ${String(error)}`))
        .finally(() => { this.#active.delete(one.id); return this.turn(signal); });
    }
  }

  async #pursue(id: number, signal: AbortSignal): Promise<void> {
    while (!signal.aborted && !this.#options.resting()) {
      const stop = new AbortController();
      this.#active.set(id, stop);
      // Relê-se em cada volta: a pessoa pode ter parado, ou mudado o que quer.
      const one = await this.#store.get(id);
      if (one?.status !== "running" || !one.state.errand) return;
      const start = Date.now();
      let state: State = one.state;
      let end: { status: "done" | "failed"; report: string };
      try {
        const { report, aloud } = splitAloud(await this.#options.perform(one.state.errand, one, AbortSignal.any([signal, stop.signal])));
        state = { ...state, ...(aloud && { aloud }) };
        end = { status: "done", report };
      } catch (error) {
        // Parado a meio: ou recomeça com o que mudou, ou espera pelo próximo arranque.
        if (stop.signal.aborted || signal.aborted) continue;
        this.#options.warn(`o pedido ${id} falhou: ${String(error)}`);
        end = { status: "failed", report: error instanceof Late ? "O agente demorou demais e foi parado. Dá para pedir como trabalho longo."
          : "O agente não conseguiu fazer isto. O plano do Claude pode ter chegado ao limite." };
      }
      if (stop.signal.aborted) continue;
      await this.#store.save(id, state, Date.now() - start);
      await this.#store.end(id, end.status, end.report);
      return this.#options.ended();
    }
  }
}
