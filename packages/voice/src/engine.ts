import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sherpa from "sherpa-onnx-node";
import { decode, encode, InputError, RATE, split, type Format } from "./audio.ts";
import { SPEAKER, VOICES, type VoiceId } from "./models.ts";
import { Pocket } from "./pocket.ts";
import { speakable } from "./text.ts";

export interface Engine {
  readonly voice: VoiceId;
  /** Texto dito no áudio. Vazio quando não há fala. `called`: deve começar pelo nome do ASTRO. Não chega a começar se `signal` já tiver sido cancelado. */
  transcribe(audio: Uint8Array, called?: boolean, signal?: AbortSignal): Promise<string>;
  /** Números que dizem como é a voz de quem falou, para comparar com outra. Nada, se falou pouco. */
  voiceprint(audio: Uint8Array): Promise<Float32Array | undefined>;
  /** O mesmo para uma frase curta, como "eu autorizo", já sem os silêncios à volta. */
  shortprint(audio: Uint8Array): Promise<Float32Array | undefined>;
  speak(text: string, format: Format): Promise<Buffer>;
  /** O mesmo, num WAV que chega à medida que é dito. */
  stream(text: string, signal: AbortSignal): AsyncIterable<Uint8Array>;
}

export const MAX_TEXT = 5_000;
const THREADS = 2;
/** Com menos som do que isto, duas vozes da mesma pessoa já não se parecem. */
const ENOUGH = 1.5 * RATE;
/** Sem os silêncios, basta isto. Quanto se acerta: docs/adr/0048-eu-autorizo.md. */
const ENOUGH_SPEECH = 0.5 * RATE;

/**
 * "Oi, Astro.", na voz do ASTRO. Ouvido antes da gravação, diz ao Parakeet a língua e o nome que aí vêm. Sem isto,
 * falha quando se fala depressa ou só se diz o nome. Ver docs/adr/0008-voz-na-vm.md. O mesmo caminho a partir de src/ e de dist/.
 */
const GREETING = fileURLToPath(new URL("../vozes/ola-astro.wav", import.meta.url));
/** Silêncio entre as duas, para se ver onde uma acaba. */
const GAP = 0.25 * RATE;

/** Abaixo destas letras, o modelo brasileiro repete muitas vezes a frase, depois de uma pausa ("Pronto. Pronto."). */
const SHORT = 30;
/** Uma frase nunca se diz mais depressa do que isto: uma pausa antes ainda é dela. */
const SECONDS_PER_LETTER = 0.04;
/** Abaixo deste volume é silêncio, e uma pausa com esta duração separa a frase da repetição. */
const QUIET = 0.012;
const PAUSE = 0.2;

const POCKET_RATE = 24_000;
const WAV_HEADER = 44;
const FRAME = POCKET_RATE / 50;

/** Uma frase curta, dita uma só vez: acaba na primeira pausa depois do tempo que ela leva a dizer. */
export async function* once(sound: AsyncIterable<Uint8Array>, text: string): AsyncGenerator<Uint8Array> {
  const least = Math.round(text.length * SECONDS_PER_LETTER * 50);
  const pause = Math.round(PAUSE * 50);
  let kept = Buffer.alloc(0);
  let header = false;
  let spoke = 0;
  let quiet = 0;
  for await (const chunk of sound) {
    kept = Buffer.concat([kept, chunk]);
    if (!header) {
      if (kept.length < WAV_HEADER) continue;
      header = true;
      yield kept.subarray(0, WAV_HEADER);
      kept = kept.subarray(WAV_HEADER);
    }
    let at = 0;
    for (; at + FRAME * 2 <= kept.length; at += FRAME * 2) {
      let sum = 0;
      for (let i = at; i < at + FRAME * 2; i += 2) sum += (kept.readInt16LE(i) / 32_768) ** 2;
      quiet = Math.sqrt(sum / FRAME) < QUIET ? quiet + 1 : 0;
      // O tempo conta desde que começou a falar.
      if (spoke > 0 || quiet === 0) spoke++;
      if (quiet >= pause && spoke - quiet >= least) {
        yield kept.subarray(0, at);
        return;
      }
    }
    if (at) yield kept.subarray(0, at);
    kept = kept.subarray(at);
  }
  if (kept.length) yield kept;
}

/** Tira o silêncio à volta da fala e deixa sempre o mesmo: em frases curtas, conta tanto como a voz. */
export function trimmed(samples: Float32Array): Float32Array | undefined {
  const size = 0.02 * RATE;
  const levels = Array.from({ length: Math.floor(samples.length / size) }, (_, i) =>
    Math.sqrt(samples.subarray(i * size, (i + 1) * size).reduce((sum, s) => sum + s * s, 0) / size));
  // Um estalido não conta como a parte mais alta.
  const loud = levels.toSorted((a, b) => a - b).at(-3) ?? 0;
  const speaks = (level: number) => level > loud * 0.08;
  if (!loud) return undefined;
  const speech = samples.subarray(Math.max(0, levels.findIndex(speaks) - 3) * size, (levels.findLastIndex(speaks) + 4) * size);
  if (speech.length < ENOUGH_SPEECH) return undefined;
  const out = new Float32Array(speech.length + 0.6 * RATE);
  out.set(speech, 0.1 * RATE);
  return out;
}

interface Speaker {
  speak(text: string, format: Format): Promise<Buffer>;
  stream(text: string, signal: AbortSignal): AsyncIterable<Uint8Array>;
}

async function createSpeaker(dir: string, id: VoiceId): Promise<Speaker> {
  const voice = VOICES[id];
  if (voice.engine === "pocket") {
    const program = join(dir, id, "pocket-tts");
    const natural = new Pocket(program, join(dir, "astro-br"), "astro-br", THREADS);
    const pocket = {
      speak: async (text: string, signal?: AbortSignal): Promise<AsyncIterable<Uint8Array>> => {
        const sound = await natural.speak(text, signal);
        return text.length < SHORT ? once(sound, text) : sound;
      },
    };
    const speaker: Speaker = {
      async speak(text, format) {
        const parts: Buffer[] = [];
        for await (const part of await pocket.speak(text)) parts.push(part as Buffer);
        const pcm = Buffer.concat(parts).subarray(WAV_HEADER);
        const samples = Float32Array.from({ length: pcm.length >> 1 }, (_, i) => pcm.readInt16LE(i * 2) / 32_768);
        if (samples.length === 0) throw new Error("O modelo de voz não produziu áudio.");
        return encode(samples, POCKET_RATE, format);
      },
      async *stream(text, signal) { yield* await pocket.speak(text, signal); },
    };
    // Uma voz que não funciona falha ao arrancar, e não na primeira resposta.
    await speaker.speak("Pronto.", "wav");
    return speaker;
  }
  const tts = await sherpa.OfflineTts.createAsync({
    model: {
      vits: {
        model: join(dir, id, voice.model),
        tokens: join(dir, id, "tokens.txt"),
        dataDir: join(dir, "pronuncia"),
      },
      numThreads: THREADS,
      provider: "cpu",
    },
    maxNumSentences: 1,
  });
  const speak = async (text: string, format: Format) => {
    const audio = await tts.generateAsync({ text, sid: 0, speed: 1, enableExternalBuffer: false });
    if (audio.samples.length === 0) throw new Error("O modelo de voz não produziu áudio.");
    return encode(audio.samples, audio.sampleRate, format);
  };
  // O Piper é rápido e só entrega a frase inteira.
  return { speak, async *stream(text) { yield await speak(text, "wav"); } };
}

/** Carrega os modelos uma vez. Ouve um pedido de cada vez e diz um de cada vez, porque cada um já usa os dois processadores. */
export async function createEngine(dir: string, voice: VoiceId): Promise<Engine> {
  const parakeet = (name: string) => join(dir, "parakeet", name);
  const recognizer = await sherpa.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: parakeet("encoder.int8.onnx"),
        decoder: parakeet("decoder.int8.onnx"),
        joiner: parakeet("joiner.int8.onnx"),
      },
      tokens: parakeet("tokens.txt"),
      modelType: "nemo_transducer",
      numThreads: THREADS,
      provider: "cpu",
    },
  });
  const speaker = await createSpeaker(dir, voice);
  // Uma instalação antiga pode ainda não o ter: sem ele, ouve-se toda a gente.
  const people = join(dir, SPEAKER.name);
  const speakers = existsSync(people) ? new sherpa.SpeakerEmbeddingExtractor({ model: people, numThreads: 1, provider: "cpu" }) : undefined;
  const print = (samples: Float32Array): Float32Array | undefined => {
    if (!speakers) return undefined;
    const stream = speakers.createStream();
    stream.acceptWaveform({ samples, sampleRate: RATE });
    return speakers.compute(stream, false);
  };
  const greeting = await decode(await readFile(GREETING));

  const read = async (samples: Float32Array): Promise<{ text: string; tokens: string[]; timestamps: number[] }> => {
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples, sampleRate: RATE });
    return recognizer.decodeAsync(stream);
  };
  const readCalled = async (samples: Float32Array): Promise<string> => {
    const both = new Float32Array(greeting.length + GAP + samples.length);
    both.set(greeting);
    both.set(samples, greeting.length + GAP);
    const { tokens, timestamps } = await read(both);
    const start = (greeting.length + GAP / 2) / RATE;
    // O ponto final da saudação pode cair já deste lado.
    return tokens.filter((_, i) => timestamps[i]! >= start).join("").replace(/^[\s\p{P}]+/u, "");
  };

  const queue = () => {
    let last: Promise<unknown> = Promise.resolve();
    return <T>(work: () => Promise<T>): Promise<T> => {
      const result = last.then(work);
      last = result.catch(() => undefined);
      return result;
    };
  };
  // Filas à parte: quem fala por cima do ASTRO não espera que ele acabe de preparar as frases seguintes.
  const hearing = queue();
  const speaking = queue();

  const prepare = (text: string): string => {
    const spoken = speakable(text);
    if (!/[\p{L}\p{N}]/u.test(spoken)) throw new InputError("Não há texto para dizer.");
    if (spoken.length > MAX_TEXT) throw new InputError(`O texto passa de ${MAX_TEXT} caracteres.`);
    return spoken;
  };

  return {
    voice,
    async transcribe(audio, called = false, signal) {
      const samples = await decode(audio);
      return hearing(async () => {
        signal?.throwIfAborted();
        const texts: string[] = [];
        for (const part of split(samples)) {
          if (part.length === 0) continue;
          texts.push((called && texts.length === 0 ? await readCalled(part) : (await read(part)).text).trim());
        }
        return texts.filter(Boolean).join(" ");
      });
    },
    async voiceprint(audio) {
      const samples = await decode(audio);
      return samples.length < ENOUGH ? undefined : print(samples);
    },
    async shortprint(audio) {
      const speech = trimmed(await decode(audio));
      return speech && print(speech);
    },
    async speak(text, format) {
      const spoken = prepare(text);
      return speaking(() => speaker.speak(spoken, format));
    },
    async *stream(text, signal) {
      const spoken = prepare(text);
      const { promise: finished, resolve: finish } = Promise.withResolvers<void>();
      await new Promise<void>((ok) => void speaking(() => { ok(); return finished; }));
      try {
        if (!signal.aborted) yield* speaker.stream(spoken, signal);
      } finally {
        finish();
      }
    },
  };
}
