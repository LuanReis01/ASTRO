import assert from "node:assert/strict";
import { test } from "node:test";
import { createLocalEmbedder } from "../src/index.ts";
import { measureRecall } from "./recall.ts";

test("30 perguntas em português: o facto certo está nos 5 primeiros em pelo menos 27", async (t) => {
  const dir = process.env["ASTRO_MODEL_DIR"];
  assert.ok(dir, "Falta ASTRO_MODEL_DIR (ver packages/memory/README.md)");
  const text = await measureRecall();
  const hybrid = await measureRecall(await createLocalEmbedder(dir));
  t.diagnostic(`só texto: ${text.hits}/30; texto e significado: ${hybrid.hits}/30`);
  t.diagnostic(`falhou: ${hybrid.misses.join(" | ") || "nenhuma"}`);
  assert.ok(hybrid.hits >= 27);
});
