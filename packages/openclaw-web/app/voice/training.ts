import type { Store } from "../store.ts";
import { openMicrophone, reason } from "./microphone.ts";
import { endings, MODEL, Speech, wakes, type Step } from "./personal.ts";
import { toWavBase64 } from "./sound.ts";
import { inSteps, Take } from "./take.ts";
import { MAYBE, SURE } from "./voice.ts";
import { afterName, spelling } from "./words.ts";

export interface Phrase {
  readonly text: string;
  readonly hint: string;
  /** Só o nome: é com estas que se aprende. As outras servem para ver se resultou. */
  readonly alone: boolean;
}

const name = (hint: string): Phrase => ({ text: "ASTRO", hint, alone: true });
const request = (text: string): Phrase => ({ text, hint: "Como faria um pedido", alone: false });
export const PHRASES: readonly Phrase[] = [
  name("Com a sua voz de sempre"),
  name("Outra vez, igual"),
  name("Um pouco mais baixo"),
  name("Um pouco mais alto"),
  name("Mais depressa"),
  name("Mais devagar"),
  request("ASTRO, que horas são?"),
  request("ASTRO, como está o tempo hoje?"),
  name("Agora mais longe do microfone"),
  name("De longe, mais alto"),
  name("De longe, de lado para o microfone"),
  name("Perto de novo, como quem chama alguém"),
  name("Como quem faz uma pergunta"),
  name("Com voz de cansaço"),
  request("ASTRO, me lembre de beber água."),
  request("ASTRO, o que eu tenho para amanhã?"),
];

export type TrainingState =
  | { readonly kind: "ready"; readonly problem?: string }
  | { readonly kind: "starting" }
  | { readonly kind: "saying"; readonly index: number; readonly speaking: boolean; readonly again?: string }
  | { readonly kind: "learning" }
  | { readonly kind: "done"; readonly before: number; readonly now: number; readonly total: number };

const LONGEST_NAME = inSteps(1.8);

interface Recording {
  readonly phrase: Phrase;
  readonly steps: readonly Step[];
  readonly heard: Promise<string | undefined>;
}

/** Se o ASTRO respondia: acorda e a transcrição tem o nome. Dito sozinho e com quase certeza, basta acordar. */
const answers = ({ phrase, steps, heard }: Pick<Recording, "phrase" | "steps"> & { heard: string | undefined }, own: readonly string[], by?: Float32Array) =>
  wakes(steps, MAYBE, by) && (heard === undefined || afterName(heard, own) !== undefined || (phrase.alone && wakes(steps, SURE, by)));

/** O treino da voz: mostra uma frase, ouve-a, passa à seguinte, e no fim aprende. Tudo fica nesta janela até ao fim. */
export class Training {
  readonly #store: Store;
  readonly #watchers = new Set<() => void>();
  #state: TrainingState = { kind: "ready" };
  #session: AbortController | undefined;
  #speech: Promise<Speech> | undefined;
  #recordings: Recording[] = [];
  readonly #take = new Take();

  constructor(store: Store) { this.#store = store; }

  readonly get = (): TrainingState => this.#state;
  readonly watch = (watcher: () => void) => {
    this.#watchers.add(watcher);
    return () => { this.#watchers.delete(watcher); };
  };
  readonly level = (): number => this.#take.level;

  #set(state: TrainingState): void {
    this.#state = state;
    for (const watcher of this.#watchers) watcher();
  }

  /** Para e deita fora as gravações. */
  stop(problem?: string): void {
    this.#session?.abort();
    this.#session = undefined;
    this.#recordings = [];
    this.#take.clear();
    this.#set({ kind: "ready", ...(problem && { problem }) });
  }

  async start(): Promise<void> {
    this.stop();
    const { signal } = (this.#session = new AbortController());
    this.#set({ kind: "starting" });
    try {
      this.#speech ??= fetch(new URL("personal.bin", location.href)).then(async (response) => {
        if (!response.ok) throw new Error(`personal.bin: ${response.status}`);
        return new Speech(await response.arrayBuffer());
      });
      const [microphone] = await Promise.all([
        openMicrophone(signal, {
          hear: (step) => this.#hear(step),
          fail: (why) => { console.error(why); this.stop("A escuta parou de funcionar. Comece de novo."); },
          lost: () => this.stop("O microfone foi desligado. Comece de novo."),
        }),
        this.#speech,
      ]);
      if (microphone && !signal.aborted) this.#next(0);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      this.#speech = undefined;
      this.stop(reason(error) ?? "Não consegui preparar o treino. Tente de novo.");
    }
  }

  #next(index: number, again?: string): void {
    if (index < PHRASES.length) return this.#set({ kind: "saying", index, speaking: false, ...(again && { again }) });
    this.#session?.abort();
    this.#take.clear();
    this.#set({ kind: "learning" });
    void this.#learn();
  }

  #hear(step: Step): void {
    const state = this.#state;
    if (state.kind !== "saying") return;
    const { index } = state;
    const taken = this.#take.hear(step);
    if (taken === "speaking") return this.#set({ ...state, speaking: true });
    if (taken === "nothing") return this.#next(index);
    if (!taken) return;
    const phrase = PHRASES[index]!;
    const { steps, audio, spoke, quiet } = taken;
    if (phrase.alone && spoke > LONGEST_NAME) return this.#next(index, "Diga só “ASTRO”, sem mais nada.");
    if (quiet) return this.#next(index, "Ouvi muito baixo. Fale mais alto ou chegue mais perto.");
    // A VM transcreve e não guarda. Se falhar, treina-se na mesma, sem saber como ela escreve o nome.
    const heard = this.#store.hear(toWavBase64(audio), crypto.randomUUID()).then(({ text }) => text, () => undefined);
    this.#recordings.push({ phrase, steps, heard });
    this.#next(index + 1);
  }

  async #learn(): Promise<void> {
    const session = this.#session;
    try {
      const speech = await this.#speech!;
      const recordings = await Promise.all(this.#recordings.map(async (r) => ({ ...r, heard: await r.heard })));
      if (session !== this.#session) return;
      const alone = recordings.filter(({ phrase }) => phrase.alone).map((r) => ({ ...r, windows: endings(r.steps) }));
      const weights = speech.learn(alone.flatMap(({ windows }) => windows));

      // Cada gravação é avaliada por um treino que não a ouviu. Senão, o resultado saía melhor do que é.
      const judged = recordings.map((r) => ({
        ...r,
        by: r.phrase.alone ? speech.learn(alone.flatMap((o) => (o.steps === r.steps ? [] : o.windows))) : weights,
      }));
      // Uma gravação que não soa às outras pode ter apanhado outra fala: o que lá se escreveu não é o nome.
      const spelt = judged.filter((r) => r.phrase.alone && wakes(r.steps, MAYBE, r.by))
        .map(({ steps, heard }) => ({ steps, name: spelling(heard ?? "") }));
      const namesWithout = (steps?: readonly Step[]) =>
        [...new Set(spelt.flatMap((s) => (s.steps === steps ? [] : s.name ?? [])))];
      const names = namesWithout();
      const before = judged.filter((r) => answers(r, [])).length;
      const now = judged.filter((r) => answers(r, namesWithout(r.steps), r.by)).length;
      await this.#store.savePersonal({ model: MODEL, weights, names });
      if (session !== this.#session) return;
      this.#recordings = [];
      this.#set({ kind: "done", before, now, total: judged.length });
    } catch (error) {
      console.error(error);
      if (session === this.#session) this.stop("Não consegui guardar o treino. Verifique a conexão e comece de novo.");
    }
  }
}
