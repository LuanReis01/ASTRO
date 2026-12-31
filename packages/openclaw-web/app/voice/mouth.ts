import { WavStream } from "./sound.ts";

/** Pede a fala ao ASTRO. O som, em WAV, vai chegando. */
export type Synth = (text: string, signal: AbortSignal) => Promise<ReadableStream<Uint8Array>>;

/** Som de uma frase, que se pode começar a ouvir antes de estar completo. */
export class Sound {
  readonly parts: AudioBuffer[] = [];
  done = false;
  /** Chegou mais som, ou acabou. */
  onMore: (() => void) | undefined;
  readonly #stop = new AbortController();
  readonly whole: Promise<boolean>;

  constructor(context: AudioContext, synth: Synth, text: string) {
    this.whole = this.#load(context, synth, text).then(() => true, (error: unknown) => {
      // Uma frase que falha salta-se: o texto dela está no ecrã.
      if (!this.#stop.signal.aborted) console.error(error);
      return false;
    }).finally(() => { this.done = true; this.onMore?.(); });
  }

  /** Já não faz falta: a VM deixa de a criar. */
  drop(): void { this.#stop.abort(); }

  async #load(context: AudioContext, synth: Synth, text: string): Promise<void> {
    const wav = new WavStream(context.sampleRate);
    const reader = (await synth(text, this.#stop.signal)).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const samples = wav.push(value);
      if (!samples.length) continue;
      const part = context.createBuffer(1, samples.length, context.sampleRate);
      part.copyToChannel(samples, 0);
      this.parts.push(part);
      this.onMore?.();
    }
  }
}

interface Line {
  readonly text: string;
  sound: Sound | undefined;
  /** Um som guardado para usar mais vezes não se deita fora. */
  readonly kept: boolean;
  /** Começou a ouvir-se. */
  onHeard: (() => void) | undefined;
}
interface Playing {
  readonly source: AudioBufferSourceNode;
  /** Quando começa a ouvir-se, e a que ponto da frase corresponde. */
  readonly at: number;
  readonly from: number;
  readonly length: number;
}

/** Frases que se pedem de avanço, para não haver silêncio entre elas. */
const AHEAD = 2;
/** Som que se junta antes de começar, para uma falha pequena da rede não o cortar. */
const CUSHION = 0.3;

/** Volume enquanto se confirma se alguém disse o nome por cima. */
const LOW = 0.3;
const FADE = 0.03;

/** Diz frases por ordem. Pode ser posta em pausa a meio de uma palavra e continuar daí. */
export class Mouth {
  readonly #context: AudioContext;
  readonly #output: GainNode;
  readonly #synth: Synth;
  readonly #onChange: () => void;
  #lines: Line[] = [];
  /** A frase atual está a ouvir-se. */
  #speaking = false;
  #playing: Playing[] = [];
  /** O pedaço seguinte da frase atual, onde ele começa na frase e quando se deve ouvir. */
  #part = 0;
  #from = 0;
  #at = 0;
  /** Onde a frase atual ficou, em segundos. */
  #offset = 0;
  #paused = false;
  /** A última frase que acabou de dizer. */
  #said = "";

  constructor(context: AudioContext, output: AudioNode, synth: Synth, onChange: () => void) {
    this.#context = context;
    this.#output = context.createGain();
    this.#output.connect(output);
    this.#synth = synth;
    this.#onChange = onChange;
  }

  /** Está a sair som. */
  get audible(): boolean { return this.#speaking; }
  /** Ainda há alguma coisa por dizer. */
  get busy(): boolean { return this.#lines.length > 0; }

  /** O que está a dizer e o que acabou de dizer, que ainda pode andar no ar. */
  get recent(): string { return `${this.#said} ${this.#lines[0]?.text ?? ""}`; }

  /** A frase que está a dizer. */
  get saying(): string { return this.#lines[0]?.text ?? ""; }

  prepare(text: string): Sound { return new Sound(this.#context, this.#synth, text); }

  say(text: string, ready?: Sound, onHeard?: () => void): void {
    this.#lines.push({ text, sound: ready, kept: ready !== undefined, onHeard });
    this.#feed();
    this.#onChange();
  }

  pause(): void {
    this.#paused = true;
    if (!this.#speaking) return;
    const now = this.#context.currentTime;
    const heard = this.#playing.findLast(({ at }) => at <= now);
    if (heard) this.#offset = heard.from + Math.min(now - heard.at, heard.length);
    this.#silence();
    this.#onChange();
  }

  /** Continua a falar, mais baixo, até `resume` ou `quiet`. */
  lower(): void { this.#volume(LOW); }

  resume(): void {
    this.#volume(1);
    if (!this.#paused) return;
    this.#paused = false;
    this.#feed();
  }

  /** Cala-se e esquece o que faltava dizer. */
  quiet(): void {
    for (const { sound, kept } of this.#lines) {
      if (sound) sound.onMore = undefined;
      if (!kept) sound?.drop();
    }
    this.#lines = [];
    this.#offset = 0;
    this.#paused = false;
    this.#silence();
    this.#volume(1);
    this.#onChange();
  }

  #volume(value: number): void {
    const now = this.#context.currentTime;
    this.#output.gain.cancelScheduledValues(now).setTargetAtTime(value, now, FADE);
  }

  #silence(): void {
    this.#speaking = false;
    for (const { source } of this.#playing) {
      source.onended = null;
      source.stop();
    }
    this.#playing = [];
    this.#part = 0;
    this.#from = 0;
  }

  /** Marca para tocar o som que já chegou da frase atual. */
  #feed(): void {
    for (const line of this.#lines.slice(0, AHEAD)) line.sound ??= this.prepare(line.text);
    const line = this.#lines[0];
    if (!line || this.#paused) return;
    const sound = line.sound!;
    sound.onMore = () => this.#feed();
    if (!this.#speaking) {
      const ready = sound.parts.reduce((total, { duration }) => total + duration, 0) - this.#offset;
      if (!sound.done && ready < CUSHION) return;
      if (ready > 0) {
        this.#speaking = true;
        this.#at = this.#context.currentTime + 0.02;
        line.onHeard?.();
        line.onHeard = undefined;
        this.#onChange();
      }
    }
    for (; this.#part < sound.parts.length; this.#part++) {
      const buffer = sound.parts[this.#part]!;
      const skip = Math.max(0, this.#offset - this.#from);
      if (skip < buffer.duration) {
        // Se o som se atrasou, continua assim que pode.
        this.#at = Math.max(this.#at, this.#context.currentTime);
        const source = this.#context.createBufferSource();
        source.buffer = buffer;
        source.connect(this.#output);
        const playing: Playing = { source, at: this.#at, from: this.#from + skip, length: buffer.duration - skip };
        source.onended = () => {
          this.#playing = this.#playing.filter((other) => other !== playing);
          this.#finish();
        };
        source.start(this.#at, skip);
        this.#playing.push(playing);
        this.#at += playing.length;
      }
      this.#from += buffer.duration;
    }
    this.#finish();
  }

  /** Passa à frase seguinte, se esta já se ouviu toda. */
  #finish(): void {
    const line = this.#lines[0];
    if (!line?.sound?.done || this.#playing.length || this.#part < line.sound.parts.length) return;
    line.sound.onMore = undefined;
    this.#silence();
    this.#offset = 0;
    this.#said = this.#lines.shift()!.text;
    this.#feed();
    this.#onChange();
  }
}
