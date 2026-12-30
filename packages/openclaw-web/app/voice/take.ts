import { STEP, STEP_SECONDS } from "./detector.ts";
import type { Step } from "./personal.ts";
import { loudness } from "./sound.ts";

export const inSteps = (seconds: number): number => Math.round(seconds / STEP_SECONDS);
const VOICE = 0.5;
/** Som de antes da fala: o modelo da palavra precisa de um segundo para ter a palavra inteira na janela. */
const BEFORE = inSteps(1.6);
const SILENCE = inSteps(0.7);
const SHORTEST = inSteps(0.16);
const LONGEST = inSteps(8);
/** Tempo para ler a frase seguinte, sem apanhar o fim da anterior. */
const REST = inSteps(0.4);
const TOO_QUIET = 0.2;

export interface Taken {
  readonly steps: readonly Step[];
  readonly audio: Float32Array;
  /** Passos com voz. */
  readonly spoke: number;
  readonly quiet: boolean;
}

/** Grava uma frase de cada vez, nos ecrãs em que se lê em voz alta: começa quando se fala e acaba quando se cala. */
export class Take {
  #kept: Step[] = [];
  #speaking = false;
  #spoke = 0;
  #silence = 0;
  #rest = 0;
  level = 0;

  clear(): void {
    this.#kept = [];
    this.level = 0;
    this.#again();
  }

  #again(): void {
    this.#speaking = false;
    this.#spoke = this.#silence = this.#rest = 0;
  }

  /** `speaking` quando começa a falar. Um estalido ou uma tosse dá `nothing`: continua à espera. */
  hear(step: Step): "speaking" | "nothing" | Taken | undefined {
    this.level = loudness(step.audio);
    this.#kept.push(step);
    const talking = step.heard.voice >= VOICE;
    if (!this.#speaking) {
      if (this.#kept.length > BEFORE) this.#kept.shift();
      this.#rest += 1;
      if (!talking || this.#rest <= REST) return undefined;
      this.#speaking = true;
      this.#spoke = 1;
      return "speaking";
    }
    if (talking) {
      this.#spoke += 1;
      this.#silence = 0;
    } else this.#silence += 1;
    if (this.#silence < SILENCE && this.#spoke < LONGEST) return undefined;

    const steps = this.#kept;
    const spoke = this.#spoke;
    this.#kept = steps.slice(-BEFORE);
    this.#again();
    if (spoke < SHORTEST) return "nothing";
    const audio = new Float32Array(steps.length * STEP);
    steps.forEach((one, i) => audio.set(one.audio, i * STEP));
    return { steps, audio, spoke, quiet: Math.max(...steps.map((one) => loudness(one.audio))) < TOO_QUIET };
  }
}
