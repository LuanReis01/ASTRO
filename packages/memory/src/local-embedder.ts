import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Tokenizer } from "@huggingface/tokenizers";
import { InferenceSession, Tensor } from "onnxruntime-node";
import type { Embedder } from "./memory.ts";
import { MODEL } from "./model.ts";

const MAX_TOKENS = 512;

/** Modelo a correr no próprio servidor: nenhum facto sai para calcular o significado. */
export async function createLocalEmbedder(dir: string, threads = 2): Promise<Embedder> {
  const json = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const tokenizer = new Tokenizer(json("tokenizer.json"), json("tokenizer_config.json"));
  const session = await InferenceSession.create(join(dir, "model.onnx"), { intraOpNumThreads: threads });

  const encode = async (text: string): Promise<number[]> => {
    const { ids } = tokenizer.encode(text, { truncation: true, max_length: MAX_TOKENS });
    const tensor = (value: (id: number) => number) =>
      new Tensor("int64", BigInt64Array.from(ids, (id) => BigInt(value(id))), [1, ids.length]);
    const inputs: Record<string, Tensor> = {
      input_ids: tensor((id) => id),
      attention_mask: tensor(() => 1),
      token_type_ids: tensor(() => 0),
    };
    const output = await session.run(
      Object.fromEntries(session.inputNames.map((name) => [name, inputs[name]!])));
    const hidden = output["last_hidden_state"]!;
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
