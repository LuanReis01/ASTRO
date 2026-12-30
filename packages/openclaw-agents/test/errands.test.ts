import assert from "node:assert/strict";
import { test } from "node:test";
import { splitAloud } from "../src/errands.ts";
import { endedAloud, nameOf, progressReply } from "../src/progress.ts";
import type { Research } from "../src/researches.ts";
import { titleFor } from "../src/tools.ts";

const one = (more: Partial<Research>): Research => ({
  id: 1, kind: "errand", doneWhen: "", documents: [], held: false, log: [], title: "aspiradores", task: "x", minutes: 5, sessionKey: "a", links: [],
  status: "running", finish: false, notes: [], state: { errand: { tool: "research" } }, spentMs: 0, failures: 0, report: null, createdAt: new Date(0), ...more,
});

test("separa o que se diz em voz alta do que fica escrito", () => {
  assert.deepEqual(splitAloud("Em voz alta: Compre o X, que custa 199 euros.\n\n## Relatório\nTudo."), { aloud: "Compre o X, que custa 199 euros.", report: "## Relatório\nTudo." });
  assert.deepEqual(splitAloud("**Em voz alta:** Veja a [loja](https://loja.pt/x), é **boa**. https://a.pt\nResto"), { aloud: "Veja a loja, é boa.", report: "Resto" });
  assert.deepEqual(splitAloud("Só o relatório."), { report: "Só o relatório." });
  assert.deepEqual(splitAloud("Em voz alta: Só isto."), { aloud: "Só isto.", report: "Só isto." });
  const long = splitAloud(`Em voz alta: ${"Uma frase. ".repeat(60)}\n\nR`).aloud!;
  assert.ok(long.length <= 400 && long.endsWith("Uma frase."), long);
});

test("diz em que ponto está cada um, sem inventar", () => {
  assert.equal(progressReply([one({})], undefined, 32_000), "A pesquisa sobre aspiradores continua: comecei há 30 segundos.");
  assert.equal(progressReply([one({ status: "waiting" })], undefined), "A pesquisa sobre aspiradores ainda está na fila.");
  assert.equal(progressReply([one({})], undefined, 5_000), "A pesquisa sobre aspiradores acaba de começar.");
  const research = one({ kind: "research", state: { questions: ["a", "b", "c"], asked: 1, findings: [{ claim: "x", url: "u", quote: "q", confirmed: true }] } });
  assert.equal(progressReply([research], undefined), "A pesquisa sobre aspiradores vai em 1 de 3 perguntas, com 1 descoberta.");
  assert.match(progressReply([research], "O plano está quase cheio."), /está à espera\. O plano está quase cheio\./);
  assert.match(progressReply([one({ kind: "work", held: true }), one({})], undefined, 5_000), /^O trabalho sobre aspiradores está em pausa\. A pesquisa/);
  assert.equal(progressReply([one({ kind: "work", state: { steps: [{ agent: "escrita", goal: "g", status: "done" }], draft: "x" } })], undefined), "O trabalho sobre aspiradores está quase: estou conferindo o resultado.");
});

test("a notícia traz a conclusão, se houver", () => {
  assert.equal(endedAloud(one({ status: "done", state: { errand: { tool: "research" }, aloud: "O X é o melhor." } })), "Terminei a pesquisa sobre aspiradores. O X é o melhor.");
  assert.equal(endedAloud(one({ status: "done" })), "Terminei a pesquisa sobre aspiradores. O resultado está na conversa.");
  assert.equal(endedAloud(one({ status: "failed" })), "Não consegui terminar a pesquisa sobre aspiradores.");
  assert.equal(nameOf(one({ title: "Prestação", state: { errand: { tool: "code" } } })), "o programa “Prestação”");
});

test("o assunto cabe numa frase", () => {
  assert.equal(titleFor("Vender o carro. Tenho 40 anos e pouco dinheiro."), "Vender o carro");
  assert.ok(titleFor("palavra ".repeat(30)).length <= 61);
});
