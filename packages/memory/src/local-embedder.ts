import type { Embedder } from "./memory.ts";
import { MODEL } from "./model.ts";
import { openModel } from "./onnx.ts";

const MAX_TOKENS = 512;

/** Modelo a correr no próprio servidor: nenhum facto sai para calcular o significado. */
export async function createLocalEmbedder(dir: string, threads = 2): Promise<Embedder> {
  const { tokenizer, run } = await openModel(dir, threads);

  const encode = async (text: string): Promise<number[]> => {
    const { ids } = tokenizer.encode(text, { truncation: true, max_length: MAX_TOKENS });
    const hidden = (await run(ids))["last_hidden_state"]!;
    const size = hidden.dims[2]!;
    const data = hidden.data as Float32Array;
    // O significado da frase é a média dos vetores das suas palavras.
    return Array.from({ length: size }, (_, d) => {
      let sum = 0;
      for (let t = 0; t < ids.length; t++) sum += data[t * size + d]!;
      return sum / ids.length;
    });
  };

  return {
    id: MODEL.id,
    async embed(texts, purpose) {
      // O modelo foi treinado com estes prefixos; sem eles acerta menos.
      const prefix = purpose === "query" ? "query: " : "passage: ";
      const vectors: number[][] = [];
      for (const text of texts) vectors.push(await encode(prefix + text));
      return vectors;
    },
  };
}
