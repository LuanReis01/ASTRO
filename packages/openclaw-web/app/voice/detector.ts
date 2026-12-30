/** Do som à palavra "ASTRO". Não depende do navegador: recebe os modelos já prontos a correr. */

/** Amostras de cada passo: 80 ms a 16 kHz. */
export const STEP = 1280;
export const STEP_SECONDS = STEP / 16_000;

const OVERLAP = 480;
const MELS = 32;
const MEL_WINDOW = 76;
const MEL_STEP = 8;
export const FEATURES = 96;
const VOICE_WINDOW = 512;
/** Abaixo disto, o que se aprendeu da voz do dono não diz nada: o limiar dela é acertado para aqui. */
const OWN_LEAST = 0.2;

export interface Models {
  /** Quantos passos de características o modelo da palavra recebe. */
  readonly wakeWindow: number;
  /** Amostras na escala de 16 bits. Devolve linhas de 32 bandas. */
  mel(samples: Float32Array): Promise<Float32Array>;
  /** 76 linhas de 32 bandas dão 96 características. */
  features(mels: Float32Array): Promise<Float32Array>;
  wake(features: Float32Array): Promise<number>;
  /** 512 amostras. Guarda o estado entre chamadas. */
  voice(samples: Float32Array): Promise<number>;
}

export interface Heard {
  /** De 0 a 1: a palavra acabou de ser dita. */
  readonly wake: number;
  /** De 0 a 1: há alguém a falar. */
  readonly voice: number;
  /** As características deste passo, para aprender uma voz. */
  readonly features: Float32Array;
}

/** O modelo de uma voz: um peso por característica, da mais antiga para a mais recente, e no fim um valor fixo. De 0 a 1. */
export function match(weights: Float32Array, window: Float32Array): number {
  let sum = weights[window.length]!;
  for (let i = 0; i < window.length; i++) sum += weights[i]! * window[i]!;
  return Math.max(0, Math.min(1, sum));
}

/** Junta ao fim e deita fora o que passar do tamanho. */
function slide(buffer: Float32Array, added: Float32Array): void {
  buffer.copyWithin(0, added.length);
  buffer.set(added, buffer.length - added.length);
}

export class Detector {
  /** O que se aprendeu da voz do dono, se ele a treinou. */
  personal: Float32Array | undefined;
  readonly #models: Models;
  readonly #audio = new Float32Array(OVERLAP + STEP);
  readonly #mels = new Float32Array(MEL_WINDOW * MELS).fill(1);
  readonly #features: Float32Array;
  #seen = 0;
  #pending = new Float32Array(0);

  constructor(models: Models) {
    this.#models = models;
    this.#features = new Float32Array(models.wakeWindow * FEATURES);
  }

  /** Recebe um passo de áudio, de -1 a 1, e diz o que se ouviu até aqui. */
  async hear(step: Float32Array): Promise<Heard> {
    slide(this.#audio, step.map((sample) => sample * 32_767));
    const mels = await this.#models.mel(this.#audio);
    slide(this.#mels, mels.slice(0, MEL_STEP * MELS).map((value) => value / 10 + 2));
    slide(this.#features, await this.#models.features(this.#mels));
    // Enquanto as janelas não se encherem de som real, o resultado não quer dizer nada.
    this.#seen += 1;
    const ready = this.#seen >= MEL_WINDOW / MEL_STEP + this.#models.wakeWindow;
    const own = this.personal ? match(this.personal, this.#features) : 0;
    const wake = Math.max(await this.#models.wake(this.#features), own >= OWN_LEAST ? own : 0);
    return { wake: ready ? wake : 0, voice: await this.#voice(step), features: this.#features.slice(-FEATURES) };
  }

  async #voice(step: Float32Array): Promise<number> {
    const samples = new Float32Array(this.#pending.length + step.length);
    samples.set(this.#pending);
    samples.set(step, this.#pending.length);
    let highest = 0;
    let at = 0;
    for (; at + VOICE_WINDOW <= samples.length; at += VOICE_WINDOW) {
      highest = Math.max(highest, await this.#models.voice(samples.slice(at, at + VOICE_WINDOW)));
    }
    this.#pending = samples.slice(at);
    return highest;
  }
}
