// Mede o critério da Fase 2: em 30 perguntas, o facto certo nos 5 primeiros em pelo menos 27.
import { Memory, type Embedder, type Reranker } from "../src/index.ts";
import { createTestDatabase } from "../test/db/database.ts";
import { FACTS, QUESTIONS } from "./dataset.ts";

export interface Recall {
  readonly hits: number;
  readonly misses: string[];
  /** Perguntas em que o facto certo ficou em primeiro. */
  readonly first: number;
}

export async function measureRecall(embedder?: Embedder, reranker?: Reranker, options: Parameters<Memory["search"]>[1] = {}): Promise<Recall> {
  const db = await createTestDatabase();
  try {
    const memory = new Memory({ pool: db.pool, embedder, reranker, onError: (error) => { throw error; } });
    for (const content of Object.values(FACTS)) await memory.remember({ content, source: { type: "user" } });
    const misses: string[] = [];
    let first = 0;
    for (const [question, expected] of QUESTIONS) {
      const { mode, results } = await memory.search(question, options);
      if (embedder && mode !== "hybrid") throw new Error("A pesquisa não usou o modelo.");
      const place = results.findIndex((r) => r.fact.content === FACTS[expected]);
      if (place < 0) misses.push(question);
      if (place === 0) first++;
    }
    return { hits: QUESTIONS.length - misses.length, misses, first };
  } finally {
    await db.drop();
  }
}
