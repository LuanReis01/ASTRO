import assert from "node:assert/strict";
import { test } from "node:test";
import { createLocalEmbedder, createLocalReranker } from "../src/index.ts";
import { measureRecall } from "./recall.ts";

test("30 perguntas em português: o facto certo está nos 5 primeiros em pelo menos 27", async (t) => {
  const dir = process.env["ASTRO_MODEL_DIR"];
  assert.ok(dir, "Falta ASTRO_MODEL_DIR (ver packages/memory/README.md)");
  const text = await measureRecall();
  const embedder = await createLocalEmbedder(dir);
  const hybrid = await measureRecall(embedder);
  const full = await measureRecall(embedder, await createLocalReranker(dir));
  for (const [name, r] of Object.entries({ "só texto": text, "e significado": hybrid, "e reordenação": full })) {
    t.diagnostic(`${name}: ${r.hits}/30 nos 5 primeiros, ${r.first}/30 em primeiro`);
  }
  t.diagnostic(`falhou: ${full.misses.join(" | ") || "nenhuma"}`);
  // Sem o modelo de reordenação, a pesquisa continua a cumprir o critério.
  assert.ok(hybrid.hits >= 27);
  assert.ok(full.hits >= hybrid.hits);
});
