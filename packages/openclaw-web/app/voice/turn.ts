import { STEP, STEP_SECONDS, type Heard } from "./detector.ts";

const steps = (seconds: number) => Math.round(seconds / STEP_SECONDS);

/** Som guardado de antes de a palavra ser reconhecida, para a ter inteira na gravação. */
const BEFORE = steps(2);
/** Uma pausa destas antes da palavra separa o pedido da conversa que já havia na sala. */
const GAP = 2;
/** A própria palavra ainda está a acabar quando é reconhecida. */
const TAIL = steps(0.24);
const SILENCE = steps(0.8);
const PATIENCE = steps(6);
const LONGEST = steps(30);
const SPOKE = steps(0.24);
/** Para calar o ASTRO sem dizer o nome dele é preciso falar um pouco, e não só tossir. */
const OVER = steps(0.4);
const VOICE = 0.5;
const VOICE_OVER = 0.7;

export type TurnEvent =
  /** Disse a palavra, ou começou a falar por cima do ASTRO. */
  | { readonly kind: "woke"; readonly named: boolean }
  /** Acabou de falar. `named` quer dizer que a gravação tem de ter a palavra. */
  | { readonly kind: "said"; readonly named: boolean; readonly audio: Float32Array };

/** Decide quando a pessoa começa e acaba um pedido. */
export class Turn {
  readonly #threshold: number;
  #kept: Float32Array[] = [];
  /** Se havia voz em cada passo guardado, enquanto espera pela palavra. */
  #voiced: boolean[] = [];
  #recording: { readonly named: boolean; length: number; spoke: number; silence: number } | undefined;
  #hits = 0;
  #over = 0;

  constructor(threshold: number) {
    this.#threshold = threshold;
  }

  get listening(): boolean { return this.#recording !== undefined; }

  cancel(): void {
    this.#recording = undefined;
    this.#kept = [];
    this.#voiced = [];
  }

  /** Onde começa a frase que tem a palavra, com um passo de folga. */
  #start(): number {
    let quiet = 0;
    // A palavra dura cerca de meio segundo: as pausas mais perto do que isso são dela.
    for (let i = this.#voiced.length - steps(0.56); i >= 0; i--) {
      quiet = this.#voiced[i] ? 0 : quiet + 1;
      if (quiet >= GAP) return i;
    }
    return 0;
  }

  /** Ouve já, sem esperar pela palavra. */
  begin(): TurnEvent {
    this.#kept = [];
    this.#recording = { named: false, length: TAIL, spoke: 0, silence: 0 };
    return { kind: "woke", named: false };
  }

  /** `interruptible`: o ASTRO está a falar e o som dele não volta pelo microfone. */
  hear(step: Float32Array, { wake, voice }: Heard, interruptible: boolean): TurnEvent | undefined {
    this.#kept.push(step);
    this.#hits = wake >= this.#threshold ? this.#hits + 1 : 0;
    const talk = this.#recording;
    if (!talk) {
      this.#voiced.push(voice >= VOICE);
      if (this.#kept.length > BEFORE) {
        this.#kept.shift();
        this.#voiced.shift();
      }
      this.#over = interruptible && voice >= VOICE_OVER ? this.#over + 1 : 0;
      const named = this.#hits >= 2;
      if (!named && this.#over < OVER) return undefined;
      this.#recording = { named, length: 0, spoke: named ? 0 : this.#over, silence: 0 };
      this.#over = 0;
      // Por cima do ASTRO, o que está antes é a voz dele.
      this.#kept = this.#kept.slice(named ? this.#start() : -OVER - TAIL);
      return { kind: "woke", named };
    }

    talk.length += 1;
    if (voice >= VOICE) {
      talk.silence = 0;
      if (talk.length > TAIL) talk.spoke += 1;
    } else talk.silence += 1;
    const finished = talk.spoke >= SPOKE && talk.silence >= SILENCE;
    if (!finished && talk.length < LONGEST && (talk.spoke >= SPOKE || talk.length < PATIENCE)) return undefined;

    const audio = new Float32Array(this.#kept.length * STEP);
    this.#kept.forEach((part, i) => audio.set(part, i * STEP));
    this.cancel();
    return { kind: "said", named: talk.named, audio };
  }
}
