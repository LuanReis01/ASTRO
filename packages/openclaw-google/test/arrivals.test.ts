import assert from "node:assert/strict";
import { test } from "node:test";
import { alertOf, lineOf, queryOf, wantedOf } from "../src/arrivals.ts";

const mail = (from: string, subject = "Olá") => ({ id: "abcdef01", from, subject, date: "", preview: "" });

test("a pesquisa só procura por remetente e assunto, sem deixar juntar mais nada", () => {
  assert.equal(queryOf(wantedOf({ from: "Ana Silva", about: "fatura" })), 'from:"Ana Silva" subject:"fatura" -from:me');
  assert.equal(queryOf(wantedOf({ from: 'ana" OR in:sent {x}' })), 'from:"ana OR in sent x" -from:me');
  assert.deepEqual(wantedOf({ about: "renda", from: "" }), { sender: undefined, about: "renda", always: false });
  for (const bad of [{}, { from: "a" }, { from: '""' }, { about: 3 }]) assert.throws(() => wantedOf(bad), JSON.stringify(bad));
});

test("a conversa mostra o endereço, sem ligações nem formatação de quem escreveu", () => {
  assert.equal(lineOf(mail('"Ana" <ana@example.com>', "**Clique** https://mau.example/x")), "📬 **Chegou um e-mail de Ana** (ana@example.com)\n\nClique (link retirado)");
  assert.match(lineOf(mail("[Banco](https://mau.example) <x@mau.example>")), /de Banco\*\* \(x@mau\.example\)/);
});

test("o aviso no telemóvel diz só quem escreveu", () => {
  const one = alertOf([mail("Ana <ana@example.com>", "Segredo")], false);
  assert.deepEqual(one, { title: "Chegou um e-mail", text: "De Ana", spoken: "Chegou um e-mail de Ana." });
  assert.equal(alertOf([mail("Ana <a@x.pt>"), mail("Rui <r@x.pt>"), mail("Ana <a@x.pt>")], false).spoken, "Chegaram e-mails de Ana e Rui.");
  assert.equal(alertOf(["A1", "B1", "C1", "D1"].map((name) => mail(name)), false).text, "De A1, B1, C1 e outros");
});
