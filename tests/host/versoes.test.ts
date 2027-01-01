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
  for (const name of ["openclaw-plugin", "openclaw-memory", "openclaw-agenda", "openclaw-screen", "openclaw-pc", "openclaw-documents", "openclaw-notes", "openclaw-google", "openclaw-agents", "openclaw-home", "openclaw-improvements", "openclaw-watch", "openclaw-models", "openclaw-web"]) {
    assert.equal(json(`packages/${name}/package.json`).peerDependencies.openclaw, tested);
  }
});

test("a VM instala a pesquisa na Internet da mesma versão do OpenClaw", () => {
  const { dependencies } = json("infra/host/runtime/package.json");
  assert.equal(dependencies["@openclaw/parallel-plugin"], dependencies.openclaw);
  assert.equal(json("package.json").devDependencies["@openclaw/parallel-plugin"], dependencies.openclaw);
});

test("a VM instala o Claude Code com que os testes correm", () => {
  const { optionalDependencies: tested } = json("package.json");
  assert.deepEqual(json("infra/host/runtime/package.json").optionalDependencies, tested);
  assert.deepEqual(Object.keys(tested), ["arm64", "x64"].map((arch) => `@anthropic-ai/claude-code-linux-${arch}`));
  assert.equal(new Set(Object.values(tested)).size, 1);
});

test("a VM instala os módulos nativos da memória e da voz nas versões testadas", () => {
  const { openclaw: _, "@openclaw/parallel-plugin": __, ...native } = json("infra/host/runtime/package.json").dependencies;
  assert.deepEqual(native, {
    ...json("packages/openclaw-memory/package.json").dependencies,
    ...json("packages/openclaw-agenda/package.json").dependencies,
    ...json("packages/openclaw-google/package.json").dependencies,
    ...json("packages/openclaw-improvements/package.json").dependencies,
    ...json("packages/openclaw-watch/package.json").dependencies,
    ...json("packages/openclaw-notes/package.json").dependencies,
    ...json("packages/voice/package.json").dependencies,
  });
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
