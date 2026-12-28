import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { decision, readAloud } from "../app/voice/consent.ts";
import { afterName, isCertain } from "../app/voice/words.ts";

const mail = (more: object = {}) => JSON.stringify({ to: ["ana.silva@example.com"], subject: "Jantar", body: "Oi, Ana! Consigo ir na sexta, depois do trabalho. Levo a sobremesa.", ...more });

describe("ler um e-mail em voz alta antes de o enviar", () => {
  test("lê para quem vai, o assunto e o texto todo, e pergunta no fim", () => {
    const lines = readAloud(mail({ cc: ["rui@example.com"] }))!;
    assert.match(lines[0]!, /ana ponto silva arroba example ponto com/);
    assert.match(lines[1]!, /cópia para rui arroba/);
    assert.match(lines[2]!, /Jantar/);
    assert.equal(lines.slice(3, -1).join(" "), "Oi, Ana! Consigo ir na sexta, depois do trabalho. Levo a sobremesa.");
  });
  test("a pergunta, ouvida pelo microfone, não se responde a si própria", () => {
    const question = readAloud(mail())!.at(-1)!;
    assert.equal(afterName(question), undefined);
    for (const part of question.split(/[.?]/)) assert.equal(decision(part, false) ?? "unclear", "unclear", part);
  });
  test("diz para onde vai um link, mesmo com outro nome por cima", () => {
    const said = readAloud(mail({ body: "Veja [o banco](https://mau.example/entrar?x=1) hoje." }))!.join(" ");
    assert.match(said, /\[o banco\] \(link para mau ponto example\)/);
  });
  test("o que não se consegue ler todo só se autoriza no ecrã", () => {
    for (const [why, description] of Object.entries({
      comprido: mail({ body: "a ".repeat(400) }), código: mail({ body: "```\nsegredo\n```" }), tabela: mail({ body: "Olá\n| a | b |" }),
      endereço: mail({ to: ["аna@example.com"] }), vazio: mail({ to: [] }), campo: mail({ bcc: ["x@example.com"] }),
      cortado: `${mail().slice(0, 40)} [CORTADO: faltam 100 caracteres]`,
    })) assert.equal(readAloud(description), undefined, why);
  });
});

describe("a resposta falada", () => {
  for (const heard of ["Pode enviar.", "Envia!", "Sim, pode enviar", "Manda o e-mail", "Confirmo", "Pode mandar agora."]) {
    test(`envia: ${heard}`, () => assert.equal(decision(heard, false), "send"));
  }
  for (const heard of ["Não.", "Cancela", "Não envia!", "Não envies", "Cancela o envio"]) {
    test(`recusa: ${heard}`, () => assert.equal(decision(heard, true), "refuse"));
  }
  for (const heard of ["Envia e muda o assunto", "Não sei se envia", "Pode enviar para o Rui também", "Muda o assunto", "Enviar amanhã", ""]) {
    test(`não decide: ${heard}`, () => assert.equal(decision(heard, true), undefined));
  }
  test("um sim curto só vale se o nome foi mesmo dito", () => {
    const said = (heard: string, own?: string[]) => decision(afterName(heard, own)!, isCertain(heard, own));
    assert.equal(said("Astro, sim."), "send");
    assert.equal(said("Acho, sim."), "unclear");
    assert.equal(said("Rastô, sim.", ["rasto"]), "send");
  });
});
