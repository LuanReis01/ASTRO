import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createGate, describe } from "../src/gate.ts";

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-gate-"));
  const audit = () => readFileSync(join(dir, "audit.jsonl"), "utf8");
  return { dir, gate: createGate(dir), audit };
};
const send = { toolName: "message", params: { action: "send", to: "ana@example.com", text: "Olá" } };

test("nível 1 passa e fica registado", () => {
  const { gate, audit } = setup();
  assert.equal(gate.evaluate({ toolName: "web_search", params: { query: "privado" } }), undefined);
  assert.match(audit(), /"outcome":"allow"/);
  assert.doesNotMatch(audit(), /privado/);
});

test("nível 2 mostra destino e conteúdo e não oferece aprovação permanente", () => {
  const { gate, audit } = setup();
  const approval = gate.evaluate(send)?.requireApproval;
  assert.ok(approval);
  assert.match(approval.description, /ana@example\.com.*Olá/);
  assert.deepEqual(approval.allowedDecisions, ["allow-once", "deny"]);
  approval.onResolution("deny");
  assert.match(audit(), /"outcome":"confirm:deny"/);
});

test("ferramenta não classificada é bloqueada", () => {
  assert.equal(setup().gate.evaluate({ toolName: "exec", params: {} })?.block, true);
});

test("travão puxado durante a espera bloqueia a ação já aprovada", () => {
  const { dir, gate } = setup();
  assert.ok(gate.evaluate(send)?.requireApproval);
  writeFileSync(join(dir, "brake"), "");
  assert.equal(gate.recheckBrake()?.block, true);
  assert.equal(gate.evaluate({ toolName: "web_search", params: {} })?.block, true);
  rmSync(join(dir, "brake"));
  assert.equal(gate.recheckBrake(), undefined);
});

test("sem registo não há ação", () => {
  const gate = createGate("/dev/null/astro");
  assert.throws(() => gate.evaluate({ toolName: "sessions_list", params: {} }));
});

test("texto de aprovação: avisa quando corta e expõe caracteres invisíveis", () => {
  const long = describe({ text: "a".repeat(2000) });
  assert.ok(long.length <= 512);
  assert.match(long, /CORTADO/);
  assert.doesNotMatch(describe({ to: "a\u202Eb\u200Bc" }), /[\u202E\u200B]/);
});
