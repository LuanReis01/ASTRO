// Mede o critério da Fase 2: em 30 perguntas, o facto certo nos 5 primeiros em pelo menos 27.
import { Memory, type Embedder } from "../src/index.ts";
import { createTestDatabase } from "../test/db/database.ts";
import { FACTS, QUESTIONS } from "./dataset.ts";

export interface Recall {
  readonly hits: number;
  readonly misses: string[];
}

export async function measureRecall(embedder?: Embedder): Promise<Recall> {
  const db = await createTestDatabase();
  try {
    const memory = new Memory({ pool: db.pool, embedder });
    for (const content of Object.values(FACTS)) await memory.remember({ content, source: { type: "user" } });
    const misses: string[] = [];
    for (const [question, expected] of QUESTIONS) {
      const { mode, results } = await memory.search(question);
      if (embedder && mode !== "hybrid") throw new Error("A pesquisa não usou o modelo.");
      if (!results.some((r) => r.fact.content === FACTS[expected])) misses.push(question);
    }
    return { hits: QUESTIONS.length - misses.length, misses };
  } finally {
    await db.drop();
  }
}
