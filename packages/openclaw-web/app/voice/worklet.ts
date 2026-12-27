import { STEP } from "./detector.ts";

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; }

const TARGET = 16_000;
const TAPS = 32;

/** Passa o som do microfone para 16 kHz e entrega-o em passos de 80 ms. */
class Microphone extends AudioWorkletProcessor {
  readonly #ratio = sampleRate / TARGET;
  readonly #filter: Float32Array;
  #input = new Float32Array(0);
  #at = 0;
  #step = new Float32Array(STEP);
  #filled = 0;

  constructor() {
    super();
    // Filtro passa-baixo, para os sons agudos não voltarem disfarçados de graves.
    const width = Math.ceil(TAPS * Math.max(1, this.#ratio));
    const cut = Math.min(0.5, 0.46 / this.#ratio);
    this.#filter = Float32Array.from({ length: width }, (_, i) => {
      const x = i - (width - 1) / 2;
      const sinc = x === 0 ? 2 * cut : Math.sin(2 * Math.PI * cut * x) / (Math.PI * x);
      return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (width - 1)));
    });
    const gain = this.#filter.reduce((sum, value) => sum + value, 0);
    this.#filter = this.#filter.map((value) => value / gain);
  }

  process([channels]: Float32Array[][]): boolean {
    const samples = channels?.[0];
    if (!samples) return true;
    const input = new Float32Array(this.#input.length + samples.length);
    input.set(this.#input);
    input.set(samples, this.#input.length);
    for (; Math.ceil(this.#at) + this.#filter.length <= input.length; this.#at += this.#ratio) {
      const start = Math.round(this.#at);
      let sum = 0;
      for (let i = 0; i < this.#filter.length; i++) sum += input[start + i]! * this.#filter[i]!;
      this.#step[this.#filled++] = sum;
      if (this.#filled < STEP) continue;
      this.port.postMessage(this.#step, [this.#step.buffer]);
      this.#step = new Float32Array(STEP);
      this.#filled = 0;
    }
    const used = Math.min(Math.floor(this.#at), input.length);
    this.#input = input.slice(used);
    this.#at -= used;
    return true;
  }
}

registerProcessor("microfone", Microphone);
