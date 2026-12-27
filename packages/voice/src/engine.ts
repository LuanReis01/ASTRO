import { join } from "node:path";
import sherpa from "sherpa-onnx-node";
import { decode, encode, InputError, RATE, split, type Format } from "./audio.ts";
import { VOICES, type VoiceId } from "./models.ts";
import { speakable } from "./text.ts";

export interface Engine {
  readonly voice: VoiceId;
  /** Texto dito no áudio. Vazio quando não há fala. */
  transcribe(audio: Uint8Array): Promise<string>;
  speak(text: string, format: Format): Promise<Buffer>;
}

export const MAX_TEXT = 5_000;
const THREADS = 2;

/** Carrega os modelos uma vez. Os pedidos correm um de cada vez, porque cada um já usa os dois processadores. */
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
  const tts = await sherpa.OfflineTts.createAsync({
    model: {
      vits: {
        model: join(dir, voice, VOICES[voice].model),
        tokens: join(dir, voice, "tokens.txt"),
        dataDir: join(dir, "pronuncia"),
      },
      numThreads: THREADS,
      provider: "cpu",
    },
    maxNumSentences: 1,
  });

  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const result = last.then(work);
    last = result.catch(() => undefined);
    return result;
  };

  return {
    voice,
    async transcribe(audio) {
      const samples = await decode(audio);
      return inTurn(async () => {
        const texts: string[] = [];
        for (const part of split(samples)) {
          if (part.length === 0) continue;
          const stream = recognizer.createStream();
          stream.acceptWaveform({ samples: part, sampleRate: RATE });
          texts.push((await recognizer.decodeAsync(stream)).text.trim());
        }
        return texts.filter(Boolean).join(" ");
      });
    },
    async speak(text, format) {
      const spoken = speakable(text);
      if (!/[\p{L}\p{N}]/u.test(spoken)) throw new InputError("Não há texto para dizer.");
      if (spoken.length > MAX_TEXT) throw new InputError(`O texto passa de ${MAX_TEXT} caracteres.`);
      const audio = await inTurn(() => tts.generateAsync({
        text: spoken,
        sid: 0,
        speed: 1,
        enableExternalBuffer: false,
      }));
      if (audio.samples.length === 0) throw new Error("O modelo de voz não produziu áudio.");
      return encode(audio.samples, audio.sampleRate, format);
    },
  };
}
