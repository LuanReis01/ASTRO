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
/** Numa conversa, para começar um pedido sem o nome é preciso falar um pouco, e não só tossir. */
const OVER = steps(0.4);
const VOICE = 0.5;
const VOICE_OVER = 0.7;

/** O ASTRO está a falar e só o nome o interrompe, ou há uma conversa aberta e o nome não é preciso. */
export type Scene = "speaking" | "open" | undefined;

/** O nome demora menos do que isto a dizer. */
const NAME = steps(0.9);
/** Por cima da fala do ASTRO pode nunca haver silêncio: pergunta-se logo se foi o nome, e não se grava mais do que isto à espera. */
const QUICK = steps(0.4);
const DOUBT = steps(4);

export type TurnEvent =
  /** Disse a palavra, ou começou a falar numa conversa aberta. `sure`: não é preciso esperar pela transcrição. */
  | { readonly kind: "woke"; readonly named: boolean; readonly sure: boolean }
  /** Pode ter acabado de falar: é o que disse até aqui. */
  | { readonly kind: "lull"; readonly named: boolean; readonly audio: Float32Array }
  /** Pode ter dito o nome, e está à espera de resposta. Só quando não é certo que o disse. */
  | { readonly kind: "named"; readonly audio: Float32Array }
  /** Continuou a falar depois de um "lull". */
  | { readonly kind: "resumed" }
  /** Acabou de falar. `named` quer dizer que a gravação tem de ter a palavra. `complete`: já tinha dito tudo quando se confirmou o nome. */
  | { readonly kind: "said"; readonly named: boolean; readonly audio: Float32Array; readonly complete: boolean };

/** Decide quando a pessoa começa e acaba um pedido. */
export class Turn {
  readonly #threshold: number;
  readonly #sure: number;
  #kept: Float32Array[] = [];
  /** Se havia voz em cada passo guardado, enquanto espera pela palavra. */
  #voiced: boolean[] = [];
  #recording: { readonly named: boolean; sure: boolean; length: number; spoke: number; silence: number; asking?: Float32Array; since?: number } | undefined;
  #last = 0;
  #over = 0;

  /** A partir de `threshold` pode ser a palavra; a partir de `sure` é quase certo. */
  constructor(threshold: number, sure: number) {
    this.#threshold = threshold;
    this.#sure = sure;
  }

  /** Está a gravar alguma coisa, que pode não ser para o ASTRO. */
  get listening(): boolean { return this.#recording !== undefined; }
  /** Está a gravar e é quase certo que é para o ASTRO. */
  get sure(): boolean { return this.#recording?.sure === true; }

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

  /**
   * A gravação de um "named" tinha mesmo o nome. Não faz nada se entretanto ela acabou ou já era certa.
   * `asked`: já tinha também um pedido, como em "ASTRO, para", e basta esperar que a pessoa se cale.
   */
  confirm(audio: Float32Array, asked = false): TurnEvent | undefined {
    const talk = this.#recording;
    if (!talk || talk.sure || talk.asking !== audio) return undefined;
    talk.sure = true;
    // Acabou agora de saber que está a ser ouvido: o tempo para fazer o pedido conta a partir daqui.
    talk.length = TAIL;
    if (asked) {
      talk.spoke = Math.max(talk.spoke, SPOKE);
      talk.since = talk.spoke;
    }
    return { kind: "woke", named: true, sure: true };
  }

  /** A gravação de um "named" não tinha o nome: deita-se fora, se entretanto ninguém disse mais nada. */
  dismiss(audio: Float32Array): void {
    if (this.#recording?.asking === audio && this.#recording.spoke < SPOKE) this.cancel();
  }

  hear(step: Float32Array, { wake, voice }: Heard, scene: Scene): TurnEvent | undefined {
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
      this.#over = scene === "open" && voice >= VOICE_OVER ? this.#over + 1 : 0;
      const named = score >= this.#threshold;
      if (!named && this.#over < OVER) return undefined;
      // Enquanto o ASTRO fala, o detetor não chega: um ruído ou o eco dele calavam-no. Decide a transcrição.
      const sure = !named || scene !== "speaking" && score >= this.#sure;
      this.#recording = { named, sure, length: 0, spoke: named ? 0 : this.#over, silence: 0 };
      this.#over = 0;
      this.#kept = this.#kept.slice(!named ? -OVER - TAIL : scene === "speaking" ? -NAME : this.#start());
      return { kind: "woke", named, sure };
    }

    talk.length += 1;
    const lulled = talk.spoke >= SPOKE && talk.silence >= LULL;
    if (voice >= VOICE) {
      talk.silence = 0;
      if (talk.length > TAIL) talk.spoke += 1;
    } else talk.silence += 1;
    if (!talk.sure && scene === "speaking" && score >= this.#sure && talk.length > NAME) {
      // Já estava a gravar um engano: o nome tem de ficar no princípio.
      this.#kept = this.#kept.slice(-NAME);
      this.#recording = { named: true, sure: false, length: 0, spoke: 0, silence: 0 };
      return undefined;
    }
    if (!talk.sure && scene !== "speaking" && score >= this.#sure) {
      talk.sure = true;
      return { kind: "woke", named: true, sure: true };
    }
    const doubt = scene === "speaking" && talk.named && !talk.sure;
    if (talk.named && !talk.sure && talk.spoke < SPOKE && talk.silence === LULL || doubt && !talk.asking && talk.length >= QUICK) {
      talk.asking = this.#audio();
      return { kind: "named", audio: talk.asking };
    }
    const finished = talk.spoke >= SPOKE && talk.silence >= SILENCE;
    if (!finished && talk.length < (doubt ? DOUBT : LONGEST) && (talk.spoke >= SPOKE || talk.length < PATIENCE)) {
      if (lulled && talk.silence === 0) return { kind: "resumed" };
      return talk.spoke >= SPOKE && talk.silence === LULL ? { kind: "lull", named: talk.named, audio: this.#audio() } : undefined;
    }

    const audio = this.#audio();
    this.cancel();
    return { kind: "said", named: talk.named, audio, complete: talk.since !== undefined && talk.spoke - talk.since < OVER };
  }

  #audio(): Float32Array {
    const audio = new Float32Array(this.#kept.length * STEP);
    this.#kept.forEach((part, i) => audio.set(part, i * STEP));
    return audio;
  }
}
