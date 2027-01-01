import assert from "node:assert/strict";
import { test } from "node:test";
import { readConflicts, readFacts, readSummary } from "../src/review.ts";

const said = ["A minha irmã chama-se  Rita e vive em Braga", "a senha do wifi é gato123"];
const answer = (...facts: object[]) => `Aqui está:\n\`\`\`json\n${JSON.stringify({ facts })}\n\`\`\``;

test("aceita só o que a pessoa disse mesmo", () => {
  const rita = { content: "A irmã chama-se Rita", kind: "fact", quote: "a minha irmã chama-se Rita" };
  assert.deepEqual(readFacts(answer(rita), said), [{ content: "A irmã chama-se Rita", kind: "fact" }]);
  for (const bad of [
    { ...rita, quote: "O meu irmão chama-se Rui" }, { ...rita, quote: "a" }, { ...rita, quote: undefined },
    { ...rita, content: "" }, { ...rita, content: 3 }, { ...rita, content: "x".repeat(501) },
    { content: "A senha do Wi-Fi é gato123", kind: "fact", quote: "senha do wifi é gato123" },
  ]) assert.deepEqual(readFacts(answer(bad), said), [], JSON.stringify(bad));
  assert.equal(readFacts(answer({ ...rita, kind: "ordem" }), said)[0]!.kind, "fact");
  assert.equal(readFacts(answer(...Array(9).fill(rita)), said).length, 5);
});

test("aceita um prazo só se for um dia do calendário", () => {
  const rita = { content: "A irmã está em Braga", kind: "fact", quote: "vive em Braga" };
  assert.equal(readFacts(answer({ ...rita, until: "2027-01-08" }), said)[0]!.validUntil, "2027-01-08");
  for (const until of ["sexta", "2027-02-30", "", null, 20270108, "2027-1-8"]) {
    assert.ok(!("validUntil" in readFacts(answer({ ...rita, until }), said)[0]!), String(until));
  }
});

test("uma resposta sem JSON é um erro, e uma lista vazia não", () => {
  assert.deepEqual(readFacts('{"facts":[]}', said), []);
  for (const bad of ["não sei", "{}", '{"facts":1}']) assert.throws(() => readFacts(bad, said), bad);
});

test("um conflito aponta para uma memória que existe e cita o que a pessoa disse", () => {
  const known = ["A irmã vive em Faro"];
  const moved = { known: "A irmã vive em Faro", content: "A irmã vive em Braga", quote: "vive em Braga" };
  const read = (one: object) => readConflicts(JSON.stringify({ facts: [], conflicts: [one] }), said, known);
  assert.deepEqual(read(moved), [{ known: known[0], content: "A irmã vive em Braga" }]);
  for (const bad of [
    { ...moved, known: "A irmã vive em Lagos" }, { ...moved, known: undefined }, { ...moved, quote: "vive em Lisboa" }, { ...moved, content: known[0] },
    { ...moved, content: "A senha é gato123", quote: "a senha do wifi é gato123" },
  ]) assert.deepEqual(read(bad), [], JSON.stringify(bad));
  assert.deepEqual(readConflicts('{"facts":[]}', said, known), []);
});

test("um resumo é curto e não leva segredos", () => {
  const read = (summary: unknown) => readSummary(JSON.stringify({ facts: [], summary }));
  assert.equal(read(" Falou da\n irmã. "), "Falou da irmã.");
  for (const bad of ["", "  ", undefined, 3, "x".repeat(401), "Disse a senha do Wi-Fi."]) assert.equal(read(bad), undefined);
});
