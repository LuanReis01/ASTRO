import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("nenhum ficheiro de instruções passa do que o OpenClaw lê", () => {
  const root = join(import.meta.dirname, "../../..");
  const most = Number(/bootstrapMaxChars: (\d+)/.exec(readFileSync(join(root, "infra/openclaw/openclaw.json5"), "utf8"))?.[1]);
  const files = globSync("agents/*/*.md", { cwd: root });
  assert.ok(most > 0 && files.length > 3);
  for (const file of files) assert.ok(readFileSync(join(root, file), "utf8").length < most, `${file} seria cortado`);
});
