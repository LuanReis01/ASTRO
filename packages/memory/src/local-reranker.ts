import { join } from "node:path";
import type { Reranker } from "./memory.ts";
import { openModel } from "./onnx.ts";

/** Chega para uma pergunta e um facto normais. Limita o tempo com mensagens longas. */
const MAX_TOKENS = 192;

/** Lê a pergunta e cada facto em conjunto, no próprio servidor. */
export async function createLocalReranker(dir: string, threads = 2): Promise<Reranker> {
  const { tokenizer, run } = await openModel(join(dir, "reranker"), threads);
  return {
    async score(query, texts) {
      const scores: number[] = [];
      for (const text of texts) {
        const { ids } = tokenizer.encode(query, { text_pair: text, truncation: true, max_length: MAX_TOKENS });
        scores.push(Number((await run(ids))["logits"]!.data[0]));
      }
      return scores;
    },
  };
}
