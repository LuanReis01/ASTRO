import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sherpa from "sherpa-onnx-node";
import { decode, encode, InputError, RATE, split, type Format } from "./audio.ts";
import { VOICES, type VoiceId } from "./models.ts";
import { Pocket } from "./pocket.ts";
import { speakable } from "./text.ts";

export interface Engine {
  readonly voice: VoiceId;
  /** Texto dito no áudio. Vazio quando não há fala. `called`: deve começar pelo nome do ASTRO. */
  transcribe(audio: Uint8Array, called?: boolean): Promise<string>;
  speak(text: string, format: Format): Promise<Buffer>;
  /** O mesmo, num WAV que chega à medida que é dito. */
  stream(text: string, signal: AbortSignal): AsyncIterable<Uint8Array>;
}

export const MAX_TEXT = 5_000;
const THREADS = 2;

/**
 * "Oi, Astro.", na voz do ASTRO. Ouvido antes da gravação, diz ao Parakeet a língua e o nome que aí vêm. Sem isto,
 * falha quando se fala depressa ou só se diz o nome. Ver docs/adr/0008-voz-na-vm.md. O mesmo caminho a partir de src/ e de dist/.
 */
const GREETING = fileURLToPath(new URL("../vozes/ola-astro.wav", import.meta.url));
/** Silêncio entre as duas, para se ver onde uma acaba. */
const GAP = 0.25 * RATE;

/**
 * O modelo brasileiro soa mais natural, mas repete muitas vezes as frases curtas ("Acesa, acesa."). Medido: até 21
 * letras repetia, a partir de 27 não. Abaixo disto fala o outro, que é mais baixo.
 */
const SHORT = 30;
const SHORT_GAIN = 1.6;

const POCKET_RATE = 24_000;
const WAV_HEADER = 44;

/** Aumenta o volume de um WAV de 16 bits que está a chegar. */
export async function* louder(sound: AsyncIterable<Uint8Array>, gain: number): AsyncGenerator<Uint8Array> {
  let header = WAV_HEADER;
  let odd = Buffer.alloc(0);
  for await (const chunk of sound) {
    let part = Buffer.concat([odd, chunk]);
    if (header) {
      const skip = Math.min(header, part.length);
      yield part.subarray(0, skip);
      header -= skip;
      part = part.subarray(skip);
    }
    const whole = part.length & ~1;
    odd = part.subarray(whole);
    const out = Buffer.alloc(whole);
    for (let i = 0; i < whole; i += 2) out.writeInt16LE(Math.max(-32_768, Math.min(32_767, Math.round(part.readInt16LE(i) * gain))), i);
    if (whole) yield out;
  }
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
    const short = new Pocket(program, join(dir, id), id, THREADS);
    const pocket = {
      speak: async (text: string, signal?: AbortSignal): Promise<AsyncIterable<Uint8Array>> =>
        text.length < SHORT ? louder(await short.speak(text, signal), SHORT_GAIN) : natural.speak(text, signal),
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
    await speaker.speak("Pronto, já estou a postos para ajudar.", "wav");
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
    async transcribe(audio, called = false) {
      const samples = await decode(audio);
      return hearing(async () => {
        const texts: string[] = [];
        for (const part of split(samples)) {
          if (part.length === 0) continue;
          texts.push((called && texts.length === 0 ? await readCalled(part) : (await read(part)).text).trim());
        }
        return texts.filter(Boolean).join(" ");
      });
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
