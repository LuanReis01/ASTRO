import assert from "node:assert/strict";
import { test } from "node:test";
import { blanksIn, savesRoutine, slipOf } from "../src/slips.ts";

test("vê os espaços que ficaram por preencher, e deixa os parênteses normais", () => {
  const body = "Olá,\n\n[Escreva aqui o corpo da mensagem, por exemplo: segue a carta]\n\nAtenciosamente,\n[Seu Nome]";
  assert.equal(blanksIn(body).length, 2);
  for (const text of ["[Nome]", "{nome}", "<seu nome>", "[o seu nome]", "[Data]", "[...]", "[Inserir motivo]", "{{nome}}"]) assert.equal(blanksIn(`Olá ${text}`).length, 1, text);
  for (const text of ["Ver a nota [1]", "[URGENTE] Reunião", "Rui <rui@exemplo.pt>", "se a < b e c > d", "Chego às oito (talvez nove)", "[nome@exemplo.pt]"]) assert.deepEqual(blanksIn(text), [], text);
  assert.deepEqual(blanksIn("Olá [Nome]", "manda um modelo a dizer Olá [Nome]"), []);
});

test("distingue guardar uma rotina de a fazer já", () => {
  for (const said of ["Cria o modo trabalho: abre o Word à esquerda e põe o volume do PC a vinte.", "cria uma rotina modo trabalho que abre o word", "quero um modo jogo que abre o discord", "Cria-me uma nova rotina", "Quando eu disser modo estudo, abre o Word e apaga a luz"]) assert.ok(savesRoutine(said), said);
  for (const said of ["Modo trabalho", "Liga o modo trabalho", "quero o modo trabalho", "Abre o Word à esquerda", "De que modo abro o Word?", "Cria um arquivo e abre o Word", ""]) assert.ok(!savesRoutine(said), said);
});

test("recusa só o que não serve", () => {
  const said = "Cria o modo trabalho: abre o Word";
  const open = { action: "open", target: "Word" };
  assert.match(slipOf("astro_pc", open, said, true)!, /astro_home_routine/);
  assert.match(slipOf("astro_home_set", { device: "Luz", on: false }, "Cria a rotina cinema: apaga a luz", true)!, /astro_home_routine/);
  assert.equal(slipOf("astro_pc", open, said, false), undefined);
  assert.equal(slipOf("astro_pc", { action: "status" }, said, true), undefined);
  assert.equal(slipOf("astro_pc", open, "Abre o Word", true), undefined);
  assert.match(slipOf("astro_mail_send", { subject: "Carta", body: "Segue.\n[Seu Nome]" }, "", false)!, /\[Seu Nome\]/);
  assert.match(slipOf("astro_message", { text: "Oi [nome]" }, "", false)!, /\[nome\]/);
  assert.equal(slipOf("astro_mail_send", { subject: "Carta", body: "Segue a carta em anexo." }, "", false), undefined);
});
