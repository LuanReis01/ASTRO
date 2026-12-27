/**
 * Aprende como uma pessoa diz "ASTRO". O modelo geral falha com algumas vozes, por isso junta-se-lhe outro, que
 * compara o que ouve com a média das gravações dessa pessoa. Corre no aparelho, em menos de um segundo.
 * Porquê assim e com que resultados: docs/adr/0019-treinar-a-voz.md.
 */
import { FEATURES, match, STEP, type Heard } from "./detector.ts";

export const WINDOW = 12;
export const SIZE = WINDOW * FEATURES;
/** Mudar quando `features.onnx` ou `personal.bin` mudarem: um treino antigo deixa de servir. */
export const MODEL = "1";

/** O que fica de um treino: o peso de cada característica, e no fim um valor fixo. */
export interface Personal {
  readonly model: string;
  readonly weights: Float32Array;
  /** Como a transcrição escreve "ASTRO" quando é esta pessoa a dizê-lo. */
  readonly names: readonly string[];
}

const LIMIT = 6;
const FRAMES_PER_HOUR = 45_000;
/** Enganos por hora de fala que se aceitam em cada limiar. Os primeiros não se ouvem: a transcrição deita-os fora. */
const MAYBE_PER_HOUR = 30;
const OFTEN_PER_HOUR = 300;
/** Passos entre dois enganos para contarem como dois. */
const APART = 25;

/** Como é a fala em geral. Criado por packages/wake-word/treino/pessoal.py. */
export class Speech {
  readonly #centre: Float32Array;
  readonly #spread: Float32Array;
  readonly #mean: Float32Array;
  readonly #time: Float32Array;
  readonly #kind: Float32Array;
  readonly #timeInverse: Float32Array;
  readonly #kindInverse: Float32Array;
  /** Fala sem a palavra, para contar enganos. */
  readonly #frames: Int8Array;

  constructor(file: ArrayBuffer) {
    let at = 0;
    const next = (length: number) => {
      const part = new Float32Array(file, at, length);
      at += length * 4;
      return part;
    };
    [this.#centre, this.#spread, this.#mean] = [next(FEATURES), next(FEATURES), next(FEATURES)];
    [this.#time, this.#kind] = [next(WINDOW ** 2), next(FEATURES ** 2)];
    [this.#timeInverse, this.#kindInverse] = [next(WINDOW ** 2), next(FEATURES ** 2)];
    this.#frames = new Int8Array(file, at);
  }

  /** Recebe a janela de características do fim de cada palavra. */
  learn(windows: readonly Float32Array[]): Float32Array {
    const far = new Float32Array(SIZE);
    for (const window of windows) window.forEach((value, i) => { far[i]! += value / windows.length; });
    far.forEach((value, i) => {
      const f = i % FEATURES;
      far[i] = (value - this.#centre[f]!) / this.#spread[f]! - this.#mean[f]!;
    });
    // Análise discriminante: a direção que mais separa a palavra da fala em geral.
    const weights = around(this.#timeInverse, far, this.#kindInverse);
    const scale = Math.sqrt(dot(weights, around(this.#time, weights, this.#kind)));
    let bias = 0;
    weights.forEach((value, i) => {
      weights[i] = value / scale;
      bias -= weights[i]! * this.#mean[i % FEATURES]!;
    });

    // Quantos desvios acima do normal são precisos, para esta voz, para não acordar com outras palavras.
    const scores = this.#score(weights, bias);
    const maybe = threshold(scores, MAYBE_PER_HOUR);
    const sure = 2 * maybe - threshold(scores, OFTEN_PER_HOUR);
    // Na escala do modelo geral, "talvez" é 0,2 e "de certeza" é 0,6.
    const slope = 0.4 / Math.max(0.1, sure - maybe);
    const learnt = new Float32Array(SIZE + 1);
    learnt[SIZE] = 0.2 + slope * (bias - maybe);
    weights.forEach((value, i) => {
      const f = i % FEATURES;
      learnt[i] = (slope * value) / this.#spread[f]!;
      learnt[SIZE]! -= learnt[i]! * this.#centre[f]!;
    });
    return learnt;
  }

  /** O resultado de cada janela da fala sem a palavra. */
  #score(weights: Float32Array, bias: number): Float32Array {
    const scores = new Float32Array(this.#frames.length / FEATURES - WINDOW + 1);
    for (let i = 0; i < scores.length; i++) {
      let sum = 0;
      for (let j = 0, at = i * FEATURES; j < SIZE; j++, at++) sum += weights[j]! * this.#frames[at]!;
      scores[i] = bias + (sum * LIMIT) / 127;
    }
    return scores;
  }
}

const dot = (a: Float32Array, b: Float32Array) => a.reduce((sum, value, i) => sum + value * b[i]!, 0);

/** left · middle · right, com matrizes quadradas dos lados. */
function around(left: Float32Array, middle: Float32Array, right: Float32Array): Float32Array {
  const half = new Float32Array(SIZE);
  for (let t = 0; t < WINDOW; t++) for (let s = 0; s < WINDOW; s++) for (let f = 0; f < FEATURES; f++) {
    half[t * FEATURES + f]! += left[t * WINDOW + s]! * middle[s * FEATURES + f]!;
  }
  const out = new Float32Array(SIZE);
  for (let t = 0; t < WINDOW; t++) for (let g = 0; g < FEATURES; g++) for (let f = 0; f < FEATURES; f++) {
    out[t * FEATURES + f]! += half[t * FEATURES + g]! * right[g * FEATURES + f]!;
  }
  return out;
}

/** O limiar mais baixo que não passa deste número de enganos por hora, contando dois passos seguidos. */
function threshold(scores: Float32Array, perHour: number): number {
  const pairs = scores.subarray(1).map((score, i) => Math.min(score, scores[i]!));
  const allowed = Math.max(1, Math.round((perHour * scores.length) / FRAMES_PER_HOUR));
  const sorted = pairs.slice().sort().reverse();
  const events = (limit: number) => {
    let count = 0;
    let last = -Infinity;
    pairs.forEach((score, i) => {
      if (score >= limit && i - last > APART) { count += 1; last = i; }
    });
    return count;
  };
  let low = 0;
  let high = Math.min(sorted.length - 1, allowed * APART * 2);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (events(sorted[middle]!) <= allowed) low = middle;
    else high = middle - 1;
  }
  return sorted[low]!;
}

/** Um passo ouvido durante o treino. */
export interface Step {
  readonly audio: Float32Array;
  readonly heard: Heard;
}

const energy = ({ audio }: Step) => audio.reduce((sum, sample) => sum + sample * sample, 0) / STEP;
/** Passos depois do fim da palavra em que ela conta como acabada de dizer. */
const AFTER = 4;
/** Abaixo da parte mais forte, 25 decibéis: a palavra já acabou. */
const FADED = 10 ** -2.5;

const windowAt = (steps: readonly Step[], end: number): Float32Array => {
  const window = new Float32Array(SIZE);
  steps.slice(end - WINDOW + 1, end + 1).forEach(({ heard }, i) => window.set(heard.features, i * FEATURES));
  return window;
};

/** As janelas do fim da palavra, numa gravação que só a tem a ela. */
export function endings(steps: readonly Step[]): Float32Array[] {
  const loud = steps.map(energy);
  const quiet = loud.toSorted((a, b) => a - b)[Math.floor(loud.length / 5)]!;
  const floor = Math.max(Math.max(...loud) * FADED, quiet * 4);
  const last = loud.findLastIndex((value) => value >= floor);
  return Array.from({ length: AFTER }, (_, i) => last + i)
    .filter((end) => end >= WINDOW - 1 && end < steps.length)
    .map((end) => windowAt(steps, end));
}

/** Se o ASTRO acordava com esta gravação: dois passos seguidos acima do limiar. */
export function wakes(steps: readonly Step[], limit: number, weights?: Float32Array): boolean {
  const scores = steps.map(({ heard }, i) =>
    Math.max(heard.wake, weights && i >= WINDOW - 1 ? match(weights, windowAt(steps, i)) : 0));
  return scores.some((score, i) => i > 0 && Math.min(score, scores[i - 1]!) >= limit);
}
