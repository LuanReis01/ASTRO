import { STEP, STEP_SECONDS, type Heard } from "./detector.ts";

const steps = (seconds: number) => Math.round(seconds / STEP_SECONDS);

/** Som guardado de antes de a palavra ser reconhecida, para a ter inteira na gravação. */
const BEFORE = steps(2);
/** Uma pausa destas antes da palavra separa o pedido da conversa que já havia na sala. */
const GAP = 2;
/** A própria palavra ainda está a acabar quando é reconhecida. */
const TAIL = steps(0.24);
/** Sem saber o que se disse, espera-se isto: o pedido também não podia seguir sem a transcrição. */
const SILENCE = steps(1.6);
/** Com este silêncio já se transcreve o que se disse até aqui. */
const LULL = steps(0.16);
/** Com este, depois de parecer que só se disse o nome, pergunta-se se foi ele. */
const ASK = steps(0.32);
/** Uma parte deste tamanho, acabada numa pausa, já não se transcreve outra vez. */
const PART = steps(2.4);
/** Por cima da fala do ASTRO, ou depois de "ASTRO, para", espera-se menos. */
const SILENCE_OVER = steps(0.8);
const PATIENCE = steps(6);
const LONGEST = steps(30);
const SPOKE = steps(0.24);
/** Numa conversa, para começar um pedido sem o nome é preciso falar um pouco, e não só tossir. */
const OVER = steps(0.4);
const VOICE = 0.5;
/** Sem o nome, exige-se mais: um espirro ou um cão chegam muitas vezes a metade. */
const VOICE_OVER = 0.8;

/** O ASTRO está a falar e só o nome o interrompe, ou há uma conversa aberta e o nome não é preciso. */
export type Scene = "speaking" | "open" | undefined;

/** O nome demora menos do que isto a dizer. */
const NAME = steps(0.9);
/** Por cima da fala do ASTRO pode nunca haver silêncio: pergunta-se logo se foi o nome, e outra vez se ainda não se percebia. Não se grava mais do que DOUBT à espera. */
const QUICK = steps(0.16);
const AGAIN = steps(0.4);
const DOUBT = steps(4);
/** O nome é uma voz: dos últimos passos, uns quantos têm de a ter. Uma porta ou um cão não chegam. */
const LATELY = steps(0.56);
/** A voz do ASTRO tapa parte da palavra, e a pontuação desce muito. A partir daqui pergunta-se, mas a transcrição tem de trazer mesmo o nome. */
const FAINT = 0.03;
const SOME = 3;

export type TurnEvent =
  /** Disse a palavra, ou começou a falar numa conversa aberta. `sure`: não é preciso esperar pela transcrição. */
  | { readonly kind: "woke"; readonly named: boolean; readonly sure: boolean }
  /** Fez uma pausa, ou acabou de falar: é o que disse desde a última parte guardada. `part` conta as que já se guardaram. */
  | { readonly kind: "lull"; readonly named: boolean; readonly part: number; readonly audio: Float32Array }
  /** Pode ter dito o nome, e está à espera de resposta. Se já era certo, só se quer saber se se ouviu alguma coisa. */
  | { readonly kind: "named"; readonly audio: Float32Array; readonly faint: boolean }
  /** Continuou a falar depois de um "lull". `kept`: a transcrição dessa parte serve, e o próximo "lull" começa depois dela. */
  | { readonly kind: "resumed"; readonly kept: boolean }
  /** Acabou de falar. `named` quer dizer que a gravação tem de ter a palavra. `complete`: já tinha dito tudo quando se confirmou o nome. `last`: a gravação do último "lull", se nada se disse depois. `faint`: o detetor mal ouviu o nome, e não serve uma palavra parecida. */
  | { readonly kind: "said"; readonly named: boolean; readonly last: Float32Array | undefined; readonly audio: Float32Array; readonly complete: boolean; readonly faint: boolean };

interface Recording {
  readonly named: boolean;
  /** A pontuação nunca chegou ao limiar normal. */
  faint: boolean;
  sure: boolean;
  length: number;
  spoke: number;
  silence: number;
  /** As perguntas "foi o nome?" sem resposta, se ainda se vai fazer outra, e se já se sabe que não foi. */
  asking: Float32Array[];
  again: boolean;
  refused: boolean;
  since?: number;
  /** Quantas partes já se guardaram, e em que passo começa e acaba a que está a ser dita. */
  part: number;
  from: number;
  to: number;
  /** O último "lull", enquanto nada se disser depois dele, e o silêncio que chega para acabar. */
  lull?: Float32Array | undefined;
  enough?: number | undefined;
}

const recording = (named: boolean, sure: boolean, length = 0, spoke = 0): Recording => ({ named, faint: false, sure, length, spoke, silence: 0, asking: [], again: false, refused: false, part: 0, from: 0, to: 0 });

/** Decide quando a pessoa começa e acaba um pedido. */
export class Turn {
  readonly #threshold: number;
  readonly #sure: number;
  #kept: Float32Array[] = [];
  /** Se havia voz em cada passo guardado, enquanto espera pela palavra. */
  #voiced: boolean[] = [];
  #recording: Recording | undefined;
  #last = 0;
  #over = 0;
  /** O volume da voz nos últimos passos, e se o que pareceu o nome já se viu que não era. */
  #lately: number[] = [];
  #spent = false;
  #calling = 0;

  /** A partir de `threshold` pode ser a palavra; a partir de `sure` é quase certo. */
  constructor(threshold: number, sure: number) {
    this.#threshold = threshold;
    this.#sure = sure;
  }

  /** Está a gravar alguma coisa, que pode não ser para o ASTRO. */
  get listening(): boolean { return this.#recording !== undefined; }
  /** Está a gravar e é quase certo que é para o ASTRO. */
  get sure(): boolean { return this.#recording?.sure === true; }

  /** De 0 a 1: alguém está a dizer o nome por cima da fala do ASTRO, e ainda não se confirmou. */
  get calling(): number { return this.#calling; }

  cancel(): void {
    this.#recording = undefined;
    this.#calling = 0;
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
    this.#recording = recording(false, true, TAIL);
    return { kind: "woke", named: false, sure: true };
  }

  /**
   * A gravação de um "named" tinha mesmo o nome. Não faz nada se entretanto ela acabou ou já era certa.
   * `asked`: já tinha também um pedido, como em "ASTRO, para", e basta esperar que a pessoa se cale.
   */
  confirm(audio: Float32Array, asked = false): TurnEvent | undefined {
    const talk = this.#recording;
    if (!talk || talk.sure || !talk.asking.includes(audio)) return undefined;
    talk.sure = true;
    // Acabou agora de saber que está a ser ouvido: o tempo para fazer o pedido conta a partir daqui.
    talk.length = TAIL;
    if (asked) {
      talk.spoke = Math.max(talk.spoke, SPOKE);
      talk.since = talk.spoke;
      talk.enough = SILENCE_OVER;
    }
    return { kind: "woke", named: true, sure: true };
  }

  /** A gravação de um "named" não tinha o nome. Se não falta outra resposta, deita-se fora, a não ser que entretanto alguém dissesse mais alguma coisa. Diz se foi engano. */
  dismiss(audio: Float32Array): boolean {
    const talk = this.#recording;
    if (!talk?.asking.includes(audio)) return !talk;
    talk.asking = talk.asking.filter((one) => one !== audio);
    if (talk.sure || talk.again || talk.asking.length) return false;
    talk.refused = true;
    this.#calling = 0;
    this.#spent = true;
    if (talk.spoke < SPOKE) this.cancel();
    return true;
  }

  /** Era quase certo que tinha sido o nome, e a gravação de um "named" não tinha nada. Deita-a fora, a não ser que entretanto alguém falasse. */
  drop(audio: Float32Array): boolean {
    const talk = this.#recording;
    if (!talk?.asking.includes(audio) || talk.spoke >= SPOKE) return false;
    this.cancel();
    return true;
  }

  /**
   * Já se sabe o que se disse até ao "lull" que trouxe esta gravação: com `seconds` de silêncio, acabou.
   * Sem efeito se entretanto a pessoa continuou a falar.
   */
  judge(audio: Float32Array, seconds: number): void {
    if (this.#recording?.lull === audio) this.#recording.enough = steps(seconds);
  }

  hear(step: Float32Array, { wake, voice }: Heard, scene: Scene): TurnEvent | undefined {
    this.#kept.push(step);
    // Um passo sozinho costuma ser engano: contam dois seguidos.
    const score = Math.min(wake, this.#last);
    this.#last = wake;
    this.#lately = [...this.#lately, voice].slice(-LATELY);
    if (score < FAINT) this.#spent = false;
    const called = scene === "speaking" && !this.#spent && this.#lately.filter((voice) => voice >= VOICE_OVER).length >= SOME ? score : 0;
    this.#calling = this.#recording?.refused || this.#recording?.sure ? 0 : called;
    const talk = this.#recording;
    if (!talk) {
      this.#voiced.push(voice >= VOICE);
      if (this.#kept.length > BEFORE) {
        this.#kept.shift();
        this.#voiced.shift();
      }
      this.#over = scene === "open" && voice >= VOICE_OVER ? this.#over + 1 : 0;
      const named = scene === "speaking" ? called >= FAINT : score >= this.#threshold;
      if (!named && this.#over < OVER) return undefined;
      // Enquanto o ASTRO fala, o detetor não chega: um ruído ou o eco dele calavam-no. Decide a transcrição.
      const sure = !named || scene !== "speaking" && score >= this.#sure;
      this.#recording = recording(named, sure, 0, named ? 0 : this.#over);
      this.#recording.faint = named && score < this.#threshold;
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
    if (!talk.sure && called >= (talk.faint ? this.#threshold : this.#sure) && talk.length > NAME) {
      // Já estava a gravar um engano: o nome tem de ficar no princípio.
      this.#kept = this.#kept.slice(-NAME);
      this.#recording = recording(true, false);
      return undefined;
    }
    if (score >= this.#threshold) talk.faint = false;
    if (!talk.sure && scene !== "speaking" && score >= this.#sure) {
      talk.sure = true;
      return { kind: "woke", named: true, sure: true };
    }
    const doubt = scene === "speaking" && talk.named && !talk.sure;
    if (doubt ? talk.length === QUICK || talk.length === AGAIN : talk.named && talk.spoke < SPOKE && talk.silence === ASK) {
      const audio = this.#audio();
      talk.asking.push(audio);
      talk.again = doubt && talk.length < AGAIN;
      return { kind: "named", audio, faint: talk.faint };
    }
    const finished = talk.spoke >= SPOKE && talk.silence >= Math.max(LULL, talk.enough ?? (scene === "speaking" ? SILENCE_OVER : SILENCE));
    if (!finished && talk.length < (doubt ? DOUBT : LONGEST) && (talk.spoke >= SPOKE || talk.length < PATIENCE)) {
      if (lulled && talk.silence === 0) {
        talk.lull = talk.enough = undefined;
        const kept = talk.to - talk.from >= PART;
        if (kept) {
          // Um passo a mais: a primeira consoante pode ainda não contar como voz.
          talk.from = talk.to - 1;
          talk.part += 1;
        }
        return { kind: "resumed", kept };
      }
      if (talk.spoke < SPOKE || talk.silence !== LULL) return undefined;
      talk.to = this.#kept.length;
      talk.lull = this.#audio(talk.from);
      return { kind: "lull", named: talk.named, part: talk.part, audio: talk.lull };
    }

    const audio = this.#audio();
    this.cancel();
    return { kind: "said", named: talk.named, last: talk.lull, audio, complete: talk.since !== undefined && talk.spoke - talk.since < OVER, faint: talk.faint };
  }

  #audio(from = 0): Float32Array {
    const parts = this.#kept.slice(from);
    const audio = new Float32Array(parts.length * STEP);
    parts.forEach((part, i) => audio.set(part, i * STEP));
    return audio;
  }
}
