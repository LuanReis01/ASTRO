import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { consumeApproval, describe } from "@astro/policy";
import { createGate } from "../src/gate.ts";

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
  assert.equal(approval.pluginId, "astro-policy");
  approval.onResolution("deny");
  assert.match(audit(), /"outcome":"confirm:deny"/);
});

test("ferramenta não classificada é bloqueada", () => {
  assert.equal(setup().gate.evaluate({ toolName: "exec", params: {} })?.block, true);
});

test("um pedido comprido lê-se por inteiro enquanto espera, e nunca o de outra chamada", () => {
  const { gate } = setup();
  const long = { toolName: "astro_mail_send", params: { to: ["ana@example.com"], body: "a".repeat(2000) + "fim\u202E" }, toolCallId: "c1" };
  const approval = gate.evaluate(long)?.requireApproval;
  assert.match(approval!.description, /CORTADO/);
  assert.match(gate.pending("c1")!, /a{2000}fim\u{FFFD}/u);
  assert.equal(gate.pending("c2"), undefined);
  gate.evaluate({ ...long, params: { body: "outro" } });
  assert.equal(gate.pending("c1"), undefined);
  approval!.onResolution("deny");
  assert.equal(gate.pending("c1"), undefined);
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

test("só uma aprovação deixa prova, e serve uma vez", () => {
  const { gate } = setup();
  const approval = gate.evaluate({ ...send, runId: "r", toolCallId: "gate-1" })?.requireApproval;
  approval?.onResolution("deny");
  assert.equal(consumeApproval("r", "gate-1"), false);
  approval?.onResolution("allow-once");
  assert.equal(consumeApproval("outra", "gate-1"), false);
  assert.equal(consumeApproval("r", "gate-1"), true);
  assert.equal(consumeApproval("r", "gate-1"), false);
});
