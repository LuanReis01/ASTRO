import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ask, beginTurn, consumeApproval, describe, isFromOwner, offerPrepare, onUnanswered } from "@astro/policy";
import { createGate } from "../src/gate.ts";
import type { Later } from "../src/later.ts";

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-gate-"));
  const audit = () => readFileSync(join(dir, "audit.jsonl"), "utf8");
  const kept: Array<Omit<Later, "id" | "askedAt">> = [];
  return { dir, gate: createGate(dir, { keep: (one) => kept.push(one) }), audit, kept };
};
const later = (one: Omit<Later, "id" | "askedAt">): Later => ({ ...one, id: "x", askedAt: 0 });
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

test("o que a chamada pede acerta-se antes de perguntar, e o que não serve não chega a perguntar-se", async () => {
  const { gate, audit } = setup();
  offerPrepare("astro_mail_send", async ({ to }) => to === "me" ? { params: { to: "eu@example.com", body: "Olá" } } : to === "x" ? { wrong: "Corrija e chame outra vez." } : undefined);
  try {
    const call = (to: string) => gate.prepared({ toolName: "astro_mail_send", params: { to, body: "Olá" } });
    const mine = await call("me");
    assert.deepEqual(mine?.params, { to: "eu@example.com", body: "Olá" });
    assert.match(mine?.requireApproval?.description ?? "", /eu@example\.com/);
    assert.deepEqual(await call("x"), { block: true, blockReason: "Corrija e chame outra vez." });
    assert.match(audit(), /"outcome":"deny"/);
    const other = await call("ana@example.com");
    assert.ok(other?.requireApproval && !("params" in other));
  } finally { offerPrepare("astro_mail_send", undefined); }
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
  // O primeiro já foi respondido: o que resta é, sem dúvida, o segundo.
  assert.equal(gate.pending("c1"), '{"body":"outro"}');
});

test("travão puxado durante a espera bloqueia a ação já aprovada", () => {
  const { dir, gate } = setup();
  assert.ok(gate.evaluate(send)?.requireApproval);
  writeFileSync(join(dir, "brake"), "");
  assert.equal(gate.recheck(send)?.block, true);
  assert.equal(gate.evaluate({ toolName: "web_search", params: {} })?.block, true);
  rmSync(join(dir, "brake"));
  assert.equal(gate.recheck(send), undefined);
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

const forget = (toolCallId: string) => ({ toolName: "astro_memory_forget", params: { id: "f1", content: "O carro é um Clio" }, runId: "r", toolCallId, sessionKey: "agent:main:a" });

test("nível 3: sem o PIN, um “sim” não autoriza; com ele, autoriza uma vez", () => {
  const { gate, audit } = setup();
  const first = gate.evaluate(forget("n3-1"))?.requireApproval;
  assert.equal(first?.severity, "critical");
  first.onResolution("allow-once");
  assert.equal(consumeApproval("r", "n3-1"), false);
  assert.match(gate.recheck(forget("n3-1"))?.blockReason ?? "", /PIN/);
  assert.match(audit(), /"level":3,"outcome":"confirm:no-pin"/);

  const second = gate.evaluate(forget("n3-2"))?.requireApproval;
  assert.equal(gate.unlock("outra"), false);
  assert.equal(gate.unlock("n3-2"), true);
  second?.onResolution("allow-once");
  assert.equal(gate.recheck(forget("n3-2")), undefined);
  assert.equal(consumeApproval("r", "n3-2"), true);
  assert.equal(gate.recheck(forget("n3-2"))?.block, true);
});

test("sem identificador da chamada, o nível 3 nunca passa", () => {
  const { gate } = setup();
  const { toolCallId: _, ...call } = forget("");
  gate.evaluate(call)?.requireApproval?.onResolution("allow-once");
  assert.equal(gate.recheck(call)?.block, true);
});

test("o PIN não destranca um pedido de nível 2 nem dois com o mesmo identificador", () => {
  const { gate } = setup();
  gate.evaluate({ ...send, toolCallId: "n2" });
  assert.equal(gate.unlock("n2"), false);
  gate.evaluate(forget("par"));
  gate.evaluate({ ...forget("par"), runId: "r2" });
  assert.equal(gate.unlock("par"), false);
});

test("sem resposta, o pedido fica para depois, e só o que o dono autorizar corre", () => {
  const { gate, kept, audit } = setup();
  const call = { ...send, runId: "r", toolCallId: "d1", sessionKey: "agent:main:a" };
  for (const outcome of ["timeout", "cancelled"]) gate.evaluate(call)?.requireApproval?.onResolution(outcome);
  assert.deepEqual(kept.map(({ toolName, level }) => [toolName, level]), [["message", 2], ["message", 2]]);

  gate.grant(later(kept[0]!));
  assert.ok(gate.evaluate({ ...call, params: { ...send.params, to: "outro@example.com" } })?.requireApproval);
  assert.equal(gate.evaluate({ ...call, runId: undefined, toolCallId: "d2" }), undefined);
  assert.equal(consumeApproval(undefined, "d2"), true);
  assert.match(audit(), /"outcome":"confirm:later"/);
  assert.ok(gate.evaluate({ ...call, toolCallId: "d3" })?.requireApproval);
});

test("o que se faz com um botão da página corre uma vez, e o registo diz de onde veio", () => {
  const { gate, audit } = setup();
  gate.grant(send, "page");
  assert.equal(gate.evaluate({ ...send, toolCallId: "p1" }), undefined);
  assert.equal(consumeApproval(undefined, "p1"), true);
  assert.match(audit(), /"outcome":"confirm:page"/);
  assert.ok(gate.evaluate({ ...send, toolCallId: "p2" })?.requireApproval);
});

test("um nível 3 autorizado mais tarde passa também na segunda verificação", () => {
  const { gate, kept } = setup();
  gate.evaluate(forget("e1"))?.requireApproval?.onResolution("timeout");
  gate.grant(later(kept[0]!));
  assert.equal(gate.evaluate(forget("e2")), undefined);
  assert.equal(gate.recheck(forget("e2")), undefined);
});

test("não fica para depois o que foi recusado, interrompido, travado, de um agente ou de uma tarefa agendada", () => {
  const { gate, kept } = setup();
  const call = { ...send, runId: "r", toolCallId: "g1", sessionKey: "agent:main:a" };
  gate.evaluate(call)?.requireApproval?.onResolution("deny");
  gate.evaluate({ ...call, signal: AbortSignal.abort() })?.requireApproval?.onResolution("cancelled");
  gate.evaluate({ ...call, sessionKey: "agent:main:subagent:astro-tarefa-1" })?.requireApproval?.onResolution("timeout");
  gate.evaluate({ ...call, runId: undefined })?.requireApproval?.onResolution("cancelled");
  const waiting = gate.evaluate(call)?.requireApproval;
  gate.stop();
  waiting?.onResolution("timeout");
  assert.deepEqual(kept, []);
});

test("um pedido feito por outro plugin também fica para depois, e não volta a perguntar", () => {
  const { gate, kept } = setup();
  onUnanswered(gate.unanswered);
  const call = { toolName: "astro_calendar_create", params: { title: "Dentista" }, runId: "r", sessionKey: "agent:main:a" };
  const asked = (toolCallId: string) => ask({ title: "x", params: call.params, runId: "r", toolCallId });
  assert.equal(gate.evaluate({ ...call, toolCallId: "h1" }), undefined);
  asked("h1")?.requireApproval.onResolution("timeout");
  assert.equal(kept[0]?.level, 1);
  gate.grant(later(kept[0]!));
  gate.evaluate({ ...call, toolCallId: "h2" });
  assert.equal(isFromOwner({ runId: "r", toolCallId: "h2" }), true);
  assert.equal(isFromOwner({ runId: "r", toolCallId: "h1" }), false);
  assert.equal(asked("h2"), undefined);
  assert.equal(consumeApproval("r", "h2"), true);
  assert.ok(asked("h2"));
});

test("o travão da página para tudo e solta-se sem reiniciar, mas não solta o da VM", () => {
  const { dir, gate } = setup();
  gate.stop();
  assert.equal(gate.evaluate({ toolName: "web_search", params: {} })?.block, true);
  assert.equal(createGate(dir).stopped(), true);
  gate.resume();
  assert.equal(gate.evaluate({ toolName: "web_search", params: {} }), undefined);
  writeFileSync(join(dir, "brake"), "");
  gate.resume();
  assert.equal(gate.stopped(), true);
});

test("parar anula o que o dono tinha acabado de autorizar na lista", () => {
  const { gate } = setup();
  gate.grant(later({ ...send, level: 2, sessionKey: "agent:main:a" }));
  gate.stop();
  gate.resume();
  assert.ok(gate.evaluate({ ...send, toolCallId: "i1" })?.requireApproval);
});

test("um teste feito no terminal não fica na lista do dono", () => {
  const { gate, kept } = setup();
  gate.evaluate({ ...send, runId: "r", toolCallId: "x1", sessionKey: "agent:main:explicit:teste" })?.requireApproval?.onResolution("timeout");
  assert.deepEqual(kept, []);
});

test("mudar um compromisso que o dono acabou de pedir não pergunta; cancelá-lo, ou mudar outro, sim", () => {
  const { gate, audit } = setup();
  const change = (toolCallId: string, more: object = {}) => ({
    toolName: "astro_calendar_change", params: { action: "update", id: "e1", event: "Dentista", when: "quinta", date: "2027-01-08", ...more }, runId: "muda", toolCallId, sessionId: "agenda",
  });
  assert.ok(gate.evaluate(change("m0"))?.requireApproval);
  beginTurn("agenda", "muda", "Passa o dentista para sexta");
  assert.equal(gate.evaluate(change("m1")), undefined);
  assert.equal(consumeApproval("muda", "m1"), true);
  assert.match(audit(), /"level":2,"outcome":"confirm:asked"/);
  for (const more of [{ action: "cancel" }, { event: "Reunião" }, { notes: "Pagar ao Zé" }]) assert.ok(gate.evaluate(change("m2", more))?.requireApproval, JSON.stringify(more));
});

test("os dados bancários ficam fora, mesmo com autorização", () => {
  const { gate, audit } = setup();
  const iban = "PT50 0002 0123 1234 5678 9015 4";
  const mail = { toolName: "astro_mail_send", params: { to: ["ana@example.com"], body: `O IBAN é ${iban}` }, toolCallId: "b1" };
  gate.grant(mail);
  assert.match(gate.evaluate(mail)?.blockReason ?? "", /dados bancários/);
  assert.equal(gate.evaluate({ toolName: "web_search", params: { query: iban } })?.block, true);
  assert.doesNotMatch(audit(), /0123/);
});
