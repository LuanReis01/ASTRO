import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RULES } from "@astro/policy";
import { titleOf } from "../app/words.ts";
import { asksPending, decision, isVerdict, MAIL, readAloud } from "../app/voice/consent.ts";
import { afterName, isCertain } from "../app/voice/words.ts";

const mail = (more: object = {}) => JSON.stringify({ to: ["ana.silva@example.com"], subject: "Jantar", body: "Oi, Ana! Consigo ir na sexta, depois do trabalho. Levo a sobremesa.", ...more });

describe("ler um e-mail em voz alta antes de o enviar", () => {
  test("lê para quem vai, o assunto e o texto todo, e pergunta no fim", () => {
    const lines = readAloud(MAIL, mail({ cc: ["rui@example.com"] }))!;
    assert.match(lines[0]!, /ana ponto silva arroba example ponto com/);
    assert.match(lines[1]!, /cópia para rui arroba/);
    assert.match(lines[2]!, /Jantar/);
    assert.equal(lines.slice(3, -1).join(" "), "Oi, Ana! Consigo ir na sexta, depois do trabalho. Levo a sobremesa.");
  });
  test("a pergunta, ouvida pelo microfone, não se responde a si própria", () => {
    const question = readAloud(MAIL, mail())!.at(-1)!;
    assert.equal(afterName(question), undefined);
    for (const part of question.split(/[.?]/)) assert.equal(decision(part, true), undefined, part);
    const words = question.split(" ");
    for (let i = 0; i < words.length; i++) assert.equal(decision(words.slice(i).join(" "), true), undefined, words.slice(i).join(" "));
  });
  test("diz para onde vai um link, mesmo com outro nome por cima", () => {
    const said = readAloud(MAIL, mail({ body: "Veja [o banco](https://mau.example/entrar?x=1) hoje." }))!.join(" ");
    assert.match(said, /\[o banco\] \(link para mau ponto example\)/);
  });
  test("o que não se consegue ler todo só se autoriza no ecrã", () => {
    for (const [why, description] of Object.entries({
      comprido: mail({ body: "a ".repeat(400) }), código: mail({ body: "```\nsegredo\n```" }), tabela: mail({ body: "Olá\n| a | b |" }),
      endereço: mail({ to: ["аna@example.com"] }), vazio: mail({ to: [] }), campo: mail({ bcc: ["x@example.com"] }),
      cortado: `${mail().slice(0, 40)} [CORTADO: faltam 100 caracteres]`,
    })) assert.equal(readAloud(MAIL, description), undefined, why);
  });
});

describe("a resposta falada", () => {
  for (const heard of ["Pode enviar.", "Envia!", "Sim, pode enviar", "Manda o e-mail", "Confirmo", "Pode mandar agora.", "Eu autorizo.", "Autorizo", "Sim, eu autorizo", "Eu autorizo o envio", "Autorizado."]) {
    test(`envia: ${heard}`, () => assert.equal(decision(heard, false), "allow"));
  }
  for (const heard of ["Não.", "Cancela", "Não envia!", "Não envies", "Cancela o envio", "Eu recuso.", "Recuso", "Eu não autorizo", "Não, eu não autorizo.", "Não autorizo", "Recuso esse pedido"]) {
    test(`recusa: ${heard}`, () => assert.equal(decision(heard, true), "refuse"));
  }
  for (const heard of ["Envia e muda o assunto", "Não sei se envia", "Pode enviar para o Rui também", "Muda o assunto", "Enviar amanhã", "Não recuso", "Eu autorizo se for barato", "Autoriza ou recusa", ""]) {
    test(`não decide: ${heard}`, () => assert.equal(decision(heard, true), undefined));
  }
  test("um sim curto só vale se o nome foi mesmo dito", () => {
    const said = (heard: string, own?: string[]) => decision(afterName(heard, own)!, isCertain(heard, own));
    assert.equal(said("Astro, sim."), "allow");
    assert.equal(said("Acho, sim."), "unclear");
    assert.equal(said("Rastô, sim.", ["rasto"]), "allow");
  });
});

describe("a pergunta de cada autorização", () => {
  test("instalar uma atualização não se confunde com aprovar uma melhoria", () => {
    const ask = (action: string) => titleOf("astro_improvements", JSON.stringify({ action, title: "Voz nova (bbbbbbbbbbbb)" }));
    assert.equal(ask("install"), "Instalar esta atualização do ASTRO?");
    assert.match(ask("approve")!, /melhoria.*Claude construir/);
    assert.doesNotMatch(titleOf("astro_improvements", '{"action":"install","ti [CORTADO: faltam 9 caracteres]')!, /melhoria|Claude/);
    assert.deepEqual(readAloud("astro_improvements", JSON.stringify({ action: "install", title: "Voz nova" }))!.slice(0, 2), ["Instalar esta atualização do ASTRO?", "Ação: instalar."]);
  });
  test("tudo o que pede sempre autorização tem uma pergunta que se percebe", () => {
    const always = Object.entries(RULES).filter(([name, rule]) => name.startsWith("astro_") && (typeof rule === "number" ? rule > 1 : "actions" in rule && Object.values(rule.actions).some((level) => level > 1)));
    assert.ok(always.length > 5);
    for (const [name] of [...always, ["astro_news"], ["astro_home_set"]] as Array<[string]>) assert.ok(titleOf(name, "{}"), name);
  });
});

describe("ler outros pedidos em voz alta", () => {
  test("diz o que é e cada parte, com as datas por extenso", () => {
    const lines = readAloud("astro_calendar_change", JSON.stringify({ action: "cancel", event: "Dentista", when: "2027-01-08T15:30:00+00:00" }))!;
    assert.deepEqual(lines.slice(0, -1), ["Mudar este compromisso no Google Calendar?", "Ação: cancelar.", "Compromisso: Dentista.", "Marcado para: 08/01/2027 às 15:30."]);
  });
  test("o que não se percebe de ouvido, ou não se conhece, fica para o ecrã", () => {
    const args = JSON.stringify({ content: "x" });
    assert.ok(readAloud("astro_agenda_create", args));
    assert.equal(readAloud("ferramenta_nova", args), undefined);
    assert.equal(readAloud(null, args), undefined);
    assert.equal(readAloud("astro_agenda_create", `${args.slice(0, 8)} [CORTADO: faltam 100 caracteres]`), undefined);
    assert.equal(readAloud("astro_agenda_create", JSON.stringify({ content: "a ".repeat(400) })), undefined);
    assert.equal(readAloud("astro_tasks", JSON.stringify({ tasks: [{ goal: "x" }] })), undefined);
  });
  test("“pode enviar” só serve para um e-mail, e “eu autorizo” para todos", () => {
    assert.equal(decision("Pode enviar", true, "astro_pc"), undefined);
    assert.equal(decision("Eu autorizo", false, "astro_pc"), "allow");
    assert.equal(decision("Pode fazer", false, "astro_pc"), "allow");
  });
});

describe("perguntar o que está à espera", () => {
  for (const heard of ["Tem algo para eu autorizar?", "Tem alguma coisa para autorizar?", "Há pedidos pendentes?", "O que falta autorizar?", "Quais pedidos precisam da minha autorização?", "Tem mais alguma autorização pendente?"]) {
    test(`sim: ${heard}`, () => assert.ok(asksPending(heard)));
  }
  for (const heard of ["Tem e-mails da Ana para aprovar o orçamento?", "Que tarefas tenho pendentes?", "Eu autorizo", "Preciso autorizar a obra", "O que tenho hoje?"]) {
    test(`não: ${heard}`, () => assert.ok(!asksPending(heard)));
  }
  test("só “autorizo” e “recuso” são decisões por si: “confirmo” pode responder a uma pergunta do modelo", () => {
    for (const said of ["Eu autorizo.", "Eu recuso.", "Não autorizo", "Autorizo sim"]) assert.ok(isVerdict(said), said);
    for (const said of ["Confirmo", "Sim", "Cancela", "Eu autorizo a compra do livro"]) assert.ok(!isVerdict(said), said);
  });
});
