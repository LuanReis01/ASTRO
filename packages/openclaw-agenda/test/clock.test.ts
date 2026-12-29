import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { clockNote, clockReply } from "../src/clock.ts";

const at = (iso: string) => (message: string) => clockReply(message, "Europe/Lisbon", new Date(iso));

describe("horas sem o modelo", () => {
  const reply = at("2026-12-28T11:20:00Z");
  for (const message of ["Que horas são?", "que horas são", "Astro, que horas são agora?", "Me diz que horas são, por favor", "Você sabe que horas são?", "Que oração?", "Coração.", "Que horas sao"]) {
    test(message, () => assert.equal(reply(message), "São 11h20."));
  }
  test("Que dia é hoje?", () => assert.equal(reply("Que dia é hoje?"), "Hoje é segunda-feira, 28 de dezembro."));
  test("a meio de uma conversa", () => assert.equal(reply("E que dia é hoje?"), "Hoje é segunda-feira, 28 de dezembro."));
  test("segue o fuso e o singular", () => {
    assert.equal(at("2026-07-01T00:05:00Z")("Que horas são?"), "É 1h05.");
    assert.equal(at("2026-12-28T15:00:00Z")("Que horas são?"), "São 15h.");
  });
  for (const message of ["Que horas são em Tóquio?", "Que horas é a reunião?", "Que dia é a consulta?", "Que horas são e o que tenho hoje?", "Que dia é hoje e amanhã?", "Oi"]) {
    test(`fica para o modelo: ${message}`, () => assert.equal(reply(message), undefined));
  }
  test("avisa o modelo só quando a pergunta ficou sem resposta à vista", () => {
    assert.match(clockNote([{ role: "user", content: "Que horas são?" }])!, /já respondeu/);
    assert.equal(clockNote([{ role: "user", content: "Que horas são?" }, { role: "assistant", content: "São 11h." }]), undefined);
    assert.equal(clockNote([]), undefined);
  });
});
