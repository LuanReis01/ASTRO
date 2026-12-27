/** Pede a fala ao ASTRO e devolve o som, num formato que o navegador saiba ler. */
export type Synth = (text: string) => Promise<ArrayBuffer>;

interface Line {
  readonly text: string;
  sound: Promise<AudioBuffer | undefined> | undefined;
}

/** Frases que se pedem de avanço, para não haver silêncio entre elas. */
const AHEAD = 2;

/** Diz frases por ordem. Pode ser posta em pausa a meio de uma palavra e continuar daí. */
export class Mouth {
  readonly #context: AudioContext;
  readonly #output: AudioNode;
  readonly #synth: Synth;
  readonly #onChange: () => void;
  #lines: Line[] = [];
  #playing: { readonly source: AudioBufferSourceNode; readonly started: number } | undefined;
  #offset = 0;
  #paused = false;
  #turn = 0;
  #saying = "";

  constructor(context: AudioContext, output: AudioNode, synth: Synth, onChange: () => void) {
    this.#context = context;
    this.#output = output;
    this.#synth = synth;
    this.#onChange = onChange;
  }

  /** Está a sair som. */
  get audible(): boolean { return this.#playing !== undefined; }
  /** Ainda há alguma coisa por dizer. */
  get busy(): boolean { return this.#lines.length > 0; }
  /** O que disse nesta resposta, para reconhecer o eco. */
  get saying(): string { return this.#saying; }

  async prepare(text: string): Promise<AudioBuffer> {
    return this.#context.decodeAudioData(await this.#synth(text));
  }

  say(text: string, ready?: AudioBuffer): void {
    this.#lines.push({ text, sound: ready && Promise.resolve(ready) });
    if (this.#lines.length === 1) void this.#next();
    else this.#fetchAhead();
    this.#onChange();
  }

  pause(): void {
    this.#paused = true;
    const playing = this.#playing;
    if (!playing) return;
    this.#offset += this.#context.currentTime - playing.started;
    this.#silence();
    this.#onChange();
  }

  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    if (this.#lines.length) void this.#next();
  }

  /** Cala-se e esquece o que faltava dizer. */
  quiet(): void {
    this.#turn += 1;
    this.#lines = [];
    this.#offset = 0;
    this.#paused = false;
    this.#saying = "";
    this.#silence();
    this.#onChange();
  }

  #silence(): void {
    const playing = this.#playing;
    this.#playing = undefined;
    if (!playing) return;
    playing.source.onended = null;
    playing.source.stop();
  }

  #fetchAhead(): void {
    for (const line of this.#lines.slice(0, AHEAD)) {
      // Uma frase que falha salta-se: o texto dela está no ecrã.
      line.sound ??= this.prepare(line.text).catch((error: unknown) => { console.error(error); return undefined; });
    }
  }

  async #next(): Promise<void> {
    const turn = this.#turn;
    const line = this.#lines[0];
    if (!line) return;
    this.#fetchAhead();
    const sound = await line.sound;
    if (turn !== this.#turn || this.#paused || this.#playing || this.#lines[0] !== line) return;
    const done = () => {
      this.#playing = undefined;
      this.#offset = 0;
      this.#lines.shift();
      if (this.#lines.length) void this.#next();
      this.#onChange();
    };
    if (!sound) return done();
    if (this.#offset === 0) this.#saying += ` ${line.text}`;
    const source = this.#context.createBufferSource();
    source.buffer = sound;
    source.connect(this.#output);
    source.onended = done;
    source.start(0, this.#offset);
    this.#playing = { source, started: this.#context.currentTime };
    this.#onChange();
  }
}
