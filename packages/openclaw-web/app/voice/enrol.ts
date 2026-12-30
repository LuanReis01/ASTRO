import type { Store } from "../store.ts";
import { openMicrophone, reason } from "./microphone.ts";
import type { Step } from "./personal.ts";
import { toWavBase64 } from "./sound.ts";
import { Take } from "./take.ts";
import { flatten } from "./words.ts";

const PHRASE = "Eu autorizo.";
/** As palavras com que se autoriza: uma voz compara-se melhor a dizer o mesmo. */
export const CONSENTS: ReadonlyArray<{ readonly text: string; readonly hint: string }> = [
  { text: PHRASE, hint: "Com a sua voz de sempre" },
  { text: PHRASE, hint: "Outra vez, igual" },
  { text: "ASTRO, eu autorizo.", hint: "Como se eu tivesse acabado de perguntar" },
  { text: PHRASE, hint: "Um pouco mais longe do microfone" },
  { text: "Pode enviar.", hint: "Com a sua voz de sempre" },
  { text: "ASTRO, pode enviar.", hint: "Como se eu tivesse acabado de perguntar" },
];
const SAID = /autoriz|envi/;

export type EnrolState =
  | { readonly kind: "ready"; readonly problem?: string }
  | { readonly kind: "starting" }
  | { readonly kind: "saying"; readonly index: number; readonly speaking: boolean; readonly again?: string }
  | { readonly kind: "checking" }
  | { readonly kind: "done" };

/** Grava a voz que pode autorizar. As gravações só vivem aqui até ao fim; a VM fica com a média delas, em números. */
export class Enrol {
  readonly #store: Store;
  readonly #watchers = new Set<() => void>();
  readonly #take = new Take();
  #state: EnrolState = { kind: "ready" };
  #session: AbortController | undefined;
  #audios: Array<string | undefined> = [];

  constructor(store: Store) { this.#store = store; }

  readonly get = (): EnrolState => this.#state;
  readonly watch = (watcher: () => void) => {
    this.#watchers.add(watcher);
    return () => { this.#watchers.delete(watcher); };
  };
  readonly level = (): number => this.#take.level;

  #set(state: EnrolState): void {
    this.#state = state;
    for (const watcher of this.#watchers) watcher();
  }

  /** Para e deita fora as gravações. */
  stop(problem?: string): void {
    this.#session?.abort();
    this.#session = undefined;
    this.#audios = [];
    this.#take.clear();
    this.#set({ kind: "ready", ...(problem && { problem }) });
  }

  async start(): Promise<void> {
    this.stop();
    const { signal } = (this.#session = new AbortController());
    this.#set({ kind: "starting" });
    try {
      const microphone = await openMicrophone(signal, {
        hear: (step) => this.#hear(step),
        fail: (why) => { console.error(why); this.stop("A escuta parou de funcionar. Comece de novo."); },
        lost: () => this.stop("O microfone foi desligado. Comece de novo."),
      });
      if (microphone && !signal.aborted) this.#say(0);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      this.stop(reason(error) ?? "Não consegui ligar o microfone. Tente de novo.");
    }
  }

  #say(index: number, again?: string): void { this.#set({ kind: "saying", index, speaking: false, ...(again && { again }) }); }

  #hear(step: Step): void {
    const state = this.#state;
    if (state.kind !== "saying") return;
    const { index } = state;
    const taken = this.#take.hear(step);
    if (taken === "speaking") return this.#set({ ...state, speaking: true });
    if (taken === "nothing") return this.#say(index);
    if (!taken) return;
    if (taken.quiet) return this.#say(index, "Ouvi muito baixo. Fale mais alto ou chegue mais perto.");
    void this.#keep(index, toWavBase64(taken.audio));
  }

  /** Confirma que se disse a frase, e não outra coisa que o microfone apanhou. */
  async #keep(index: number, audio: string): Promise<void> {
    const session = this.#session;
    this.#set({ kind: "checking" });
    try {
      const { text } = await this.#store.hear(audio, crypto.randomUUID());
      if (session !== this.#session) return;
      if (!SAID.test(flatten(text))) return this.#say(index, "Não entendi. Leia a frase outra vez.");
      this.#audios[index] = audio;
      let next = CONSENTS.findIndex((_, i) => this.#audios[i] === undefined);
      if (next >= 0) return this.#say(next);
      const again = await this.#store.learnVoice(this.#audios as string[]);
      if (session !== this.#session) return;
      if (!again.length) {
        this.stop();
        return this.#set({ kind: "done" });
      }
      for (const one of again) this.#audios[one] = undefined;
      next = Math.min(...again);
      this.#say(next, "Esta gravação ficou diferente das outras. Leia outra vez, num lugar mais silencioso.");
    } catch (error) {
      console.error(error);
      if (session === this.#session) this.stop("Não consegui gravar a sua voz: o serviço de voz não respondeu. Tente de novo.");
    }
  }
}
