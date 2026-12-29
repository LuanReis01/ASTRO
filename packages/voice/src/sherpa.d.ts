/** Só o que o ASTRO usa. O pacote não traz tipos. */
declare module "sherpa-onnx-node" {
  interface Stream {
    acceptWaveform(audio: { samples: Float32Array; sampleRate: number }): void;
  }
  class OfflineRecognizer {
    static createAsync(config: object): Promise<OfflineRecognizer>;
    createStream(): Stream;
    decodeAsync(stream: Stream): Promise<{ text: string; tokens: string[]; timestamps: number[] }>;
  }
  class OfflineTts {
    static createAsync(config: object): Promise<OfflineTts>;
    generateAsync(request: {
      text: string;
      sid: number;
      speed: number;
      enableExternalBuffer: boolean;
    }): Promise<{ samples: Float32Array; sampleRate: number }>;
  }
  class SpeakerEmbeddingExtractor {
    constructor(config: object);
    createStream(): Stream;
    compute(stream: Stream, enableExternalBuffer: boolean): Float32Array;
  }
  const sherpa: {
    SpeakerEmbeddingExtractor: typeof SpeakerEmbeddingExtractor;
    OfflineRecognizer: typeof OfflineRecognizer;
    OfflineTts: typeof OfflineTts;
  };
  export default sherpa;
}
