import assert from "node:assert/strict";
import { test } from "node:test";
import { RULES } from "@astro/policy";
import { GROUPS } from "../../openclaw-models/src/tools.ts";
import { READY, readyBeside, readyNamed, recallReady } from "../src/ready.ts";

const asked = (message: string) => recallReady(message, []).one?.name;

test("reconhece o pedido, dito de várias maneiras", () => {
  const cases: Record<string, string[]> = {
    "Rever a semana": ["Vamos rever a semana", "Revê a minha semana", "Faz a revisão semanal", "Como foi a minha semana?", "Fecha a semana comigo"],
    "Preparar uma viagem": ["Ajuda-me a organizar uma viagem a Roma", "Planeja as minhas férias", "Vou viajar em março, o que preciso?"],
    "Rever um contrato": ["Analisa este contrato", "Vê se o contrato da casa tem riscos", "Posso assinar este contrato?", "Lê com atenção o meu contrato", "Este contrato tem alguma armadilha?"],
    "Analisar uma planilha": ["Analisa esta planilha", "Que conclusões tiras deste Excel?", "O que mostra a planilha das despesas?"],
    "Estudar um tema": ["Quero aprender inglês", "Ensina-me como funciona a bolsa", "Me ajuda a estudar para o exame", "Faz um plano de estudos"],
    "Fazer uma reclamação": ["Escreve uma reclamação à operadora", "Quero reclamar da loja", "Quero fazer uma queixa"],
  };
  for (const [name, messages] of Object.entries(cases)) for (const message of messages) assert.equal(asked(message), name, message);
});

test("não se mete no que é outra coisa", () => {
  for (const message of [
    "Que horas são?", "Acende a luz", "Que tempo vai fazer esta semana?", "O que tenho esta semana?", "Resume as notícias da semana", "Faz o relatório da semana",
    "Faz uma planilha das despesas", "Escreve um contrato de arrendamento", "A minha mãe viajou ontem", "Quando é que acaba o contrato da luz?",
    "O chefe reclamou comigo", "Tenho uma reclamação no e-mail?", "Lembra-me de estudar às 18h", "Aprende a fechar a semana", "Quando eu disser rever a semana, abre o Excel",
  ]) assert.equal(asked(message), undefined, message);
});

test("diz quais há só a quem pergunta, e o que a pessoa ensinou com o mesmo nome fica no lugar", () => {
  assert.deepEqual(recallReady("Que procedimentos você tem?", []).names, READY.map(({ name }) => name));
  assert.deepEqual(recallReady("Bom dia", []), {});
  const taught = [{ name: "rever a SEMANA", useWhen: "x", steps: "x", knowledge: "", quality: "", examples: "" }];
  assert.equal(recallReady("Vamos rever a semana", taught).one, undefined);
  assert.equal(readyBeside(taught).length, READY.length - 1);
  assert.equal(readyNamed("Rever a semana ")?.name, "Rever a semana");
  assert.equal(readyNamed("semana"), undefined);
});

test("só fala de ferramentas que existem, e cabe no que um procedimento pode ter", () => {
  const known = new Set([...Object.keys(RULES), ...GROUPS.flatMap(({ tools }) => tools)]);
  for (const { name, useWhen, steps, knowledge, quality } of READY) {
    for (const [tool] of `${steps} ${knowledge} ${quality}`.matchAll(/astro_\w+/g)) assert.ok(known.has(tool), `${name}: ${tool}`);
    assert.ok(name.length <= 80 && useWhen.length <= 300 && steps.length <= 4000 && knowledge.length <= 4000 && quality.length <= 1000, name);
  }
});
