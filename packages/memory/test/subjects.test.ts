import assert from "node:assert/strict";
import { test } from "node:test";
import { subjectsOf } from "../src/subjects.ts";

const of = (...contents: string[]) => subjectsOf(contents.map((content, i) => ({ id: String(i), content }))).map(({ name, ids }) => `${name} ${ids.join()}`);

test("um assunto junta as memórias que falam do mesmo, com ou sem acento e no plural", () => {
  assert.deepEqual(of("A irmã vive em Lyon", "Vai a Lyon visitar a irma na Páscoa", "Tem dois gatos", "O gato chama-se Faísca"), ["gato 2,3", "irmã 0,1", "Lyon 0,1"]);
  assert.deepEqual(of("Teve duas reuniões", "A reunião correu bem"), ["reunião 0,1"]);
});

test("palavras de todos os dias, dias da semana e números não são assuntos", () => {
  assert.deepEqual(of("Vai ao ginásio às segundas depois das 18h", "Prefere café depois das segundas 18h", "A mãe chama-se Rita", "O chefe chama-se Rui"), []);
});

test("o que está em quase todas não junta nada", () => {
  assert.deepEqual(of(...Array.from({ length: 7 }, (_, n) => `Empresa ${"abcdefg"[n]}xyz`)), []);
});

test("a ordem das memórias não muda os assuntos", () => {
  const some = ["O Clio é cinzento", "Trocou os pneus do Clio", "Os pneus são Michelin"].map((content, i) => ({ id: String(i), content }));
  assert.deepEqual(subjectsOf(some), subjectsOf([...some].reverse()));
});
