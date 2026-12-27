import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const ROOT = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");
const json = (path: string) => JSON.parse(read(path));

test("a VM instala a versão do OpenClaw com que os testes correm", () => {
  const tested = json("package.json").devDependencies.openclaw;
  assert.match(tested, /^\d+\.\d+\.\d+$/);
  assert.equal(json("infra/host/runtime/package.json").dependencies.openclaw, tested);
  assert.equal(json("infra/host/runtime/package-lock.json").packages["node_modules/openclaw"].version, tested);
  assert.equal(json("packages/openclaw-plugin/package.json").peerDependencies.openclaw, tested);
});

test("todos os pacotes da VM vêm do npm e têm soma de verificação", () => {
  const packages: Record<string, { resolved?: string; integrity?: string; inBundle?: boolean }> =
    json("infra/host/runtime/package-lock.json").packages;
  for (const [name, entry] of Object.entries(packages)) {
    if (name === "" || entry.inBundle) continue;
    assert.match(entry.resolved ?? "", /^https:\/\/registry\.npmjs\.org\//, name);
    assert.match(entry.integrity ?? "", /^sha512-/, name);
  }
});

test("o Node.js da VM é o do CI", () => {
  const version = /^NODE_VERSAO=(.+)$/m.exec(read("infra/host/versoes.env"))?.[1];
  assert.match(read(".github/workflows/ci.yml"), new RegExp(`node-version: ${version}\\b`));
});
