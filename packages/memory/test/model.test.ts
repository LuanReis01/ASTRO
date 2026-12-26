import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { downloadModel } from "../src/model.ts";

test("um ficheiro do modelo diferente do esperado é recusado e não fica no disco", async () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-modelo-"));
  await assert.rejects(downloadModel(dir, async () => new Response("adulterado")), /checksum/);
  assert.deepEqual(readdirSync(dir), []);
});

test("um erro do servidor aparece com o código", async () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-modelo-"));
  await assert.rejects(downloadModel(dir, async () => new Response("", { status: 503 })), /503/);
  assert.deepEqual(readdirSync(dir), []);
});
