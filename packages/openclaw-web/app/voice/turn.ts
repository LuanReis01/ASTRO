import { STEP, STEP_SECONDS, type Heard } from "./detector.ts";

const steps = (seconds: number) => Math.round(seconds / STEP_SECONDS);

/** Som guardado de antes de a palavra ser reconhecida, para a ter inteira na gravação. */
const BEFORE = steps(2);
/** Uma pausa destas antes da palavra separa o pedido da conversa que já havia na sala. */
const GAP = 2;
/** A própria palavra ainda está a acabar quando é reconhecida. */
const TAIL = steps(0.24);
const SILENCE = steps(0.8);
/** Com este silêncio já se adianta a transcrição. Se a pessoa continuar a falar, deita-se fora. */
const LULL = steps(0.32);
const PATIENCE = steps(6);
const LONGEST = steps(30);
const SPOKE = steps(0.24);
/** Para calar o ASTRO sem dizer o nome dele é preciso falar um pouco, e não só tossir. */
const OVER = steps(0.4);
const VOICE = 0.5;
const VOICE_OVER = 0.7;

export type TurnEvent =
  /** Disse a palavra, ou começou a falar por cima do ASTRO. `sure`: não é preciso esperar pela transcrição. */
  | { readonly kind: "woke"; readonly named: boolean; readonly sure: boolean }
  /** Pode ter acabado de falar: é o que disse até aqui. */
  | { readonly kind: "lull"; readonly audio: Float32Array }
  /** Pode ter dito só o nome, e está à espera de resposta. Só quando não é certo que o disse. */
  | { readonly kind: "named"; readonly audio: Float32Array }
  /** Continuou a falar depois de um "lull". */
  | { readonly kind: "resumed" }
  /** Acabou de falar. `named` quer dizer que a gravação tem de ter a palavra. */
  | { readonly kind: "said"; readonly named: boolean; readonly audio: Float32Array };

/** Decide quando a pessoa começa e acaba um pedido. */
export class Turn {
  readonly #threshold: number;
  readonly #sure: number;
  #kept: Float32Array[] = [];
  /** Se havia voz em cada passo guardado, enquanto espera pela palavra. */
  #voiced: boolean[] = [];
  #recording: { readonly named: boolean; sure: boolean; length: number; spoke: number; silence: number; asking?: Float32Array } | undefined;
  #last = 0;
  #over = 0;

  /** A partir de `threshold` pode ser a palavra; a partir de `sure` é quase certo. */
  constructor(threshold: number, sure: number) {
    this.#threshold = threshold;
    this.#sure = sure;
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
    this.#recording = { named: false, sure: true, length: TAIL, spoke: 0, silence: 0 };
    return { kind: "woke", named: false, sure: true };
  }

  /** A gravação de um "named" tinha mesmo o nome. Não faz nada se entretanto ela acabou ou já era certa. */
  confirm(audio: Float32Array): TurnEvent | undefined {
    const talk = this.#recording;
    if (!talk || talk.sure || talk.asking !== audio) return undefined;
    talk.sure = true;
    // Acabou agora de saber que está a ser ouvido: o tempo para fazer o pedido conta a partir daqui.
    talk.length = TAIL;
    return { kind: "woke", named: true, sure: true };
  }

  /** `interruptible`: o ASTRO está a falar e o som dele não volta pelo microfone. */
  hear(step: Float32Array, { wake, voice }: Heard, interruptible: boolean): TurnEvent | undefined {
    this.#kept.push(step);
    // Um passo sozinho costuma ser engano: contam dois seguidos.
    const score = Math.min(wake, this.#last);
    this.#last = wake;
    const talk = this.#recording;
    if (!talk) {
      this.#voiced.push(voice >= VOICE);
      if (this.#kept.length > BEFORE) {
        this.#kept.shift();
        this.#voiced.shift();
      }
      this.#over = interruptible && voice >= VOICE_OVER ? this.#over + 1 : 0;
      const named = score >= this.#threshold;
      if (!named && this.#over < OVER) return undefined;
      const sure = !named || score >= this.#sure;
      this.#recording = { named, sure, length: 0, spoke: named ? 0 : this.#over, silence: 0 };
      this.#over = 0;
      // Por cima do ASTRO, o que está antes é a voz dele.
      this.#kept = this.#kept.slice(named ? this.#start() : -OVER - TAIL);
      return { kind: "woke", named, sure };
    }

    talk.length += 1;
    const lulled = talk.spoke >= SPOKE && talk.silence >= LULL;
    if (voice >= VOICE) {
      talk.silence = 0;
      if (talk.length > TAIL) talk.spoke += 1;
    } else talk.silence += 1;
    if (!talk.sure && score >= this.#sure) {
      talk.sure = true;
      return { kind: "woke", named: true, sure: true };
    }
    if (talk.named && !talk.sure && talk.spoke < SPOKE && talk.silence === LULL) {
      talk.asking = this.#audio();
      return { kind: "named", audio: talk.asking };
    }
    const finished = talk.spoke >= SPOKE && talk.silence >= SILENCE;
    if (!finished && talk.length < LONGEST && (talk.spoke >= SPOKE || talk.length < PATIENCE)) {
      if (lulled && talk.silence === 0) return { kind: "resumed" };
      return talk.spoke >= SPOKE && talk.silence === LULL ? { kind: "lull", audio: this.#audio() } : undefined;
    }

    const audio = this.#audio();
    this.cancel();
    return { kind: "said", named: talk.named, audio };
  }

  #audio(): Float32Array {
    const audio = new Float32Array(this.#kept.length * STEP);
    this.#kept.forEach((part, i) => audio.set(part, i * STEP));
    return audio;
  }
}
