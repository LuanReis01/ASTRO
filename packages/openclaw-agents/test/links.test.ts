import assert from "node:assert/strict";
import { test } from "node:test";
import { Given, linksIn, Seen } from "../src/links.ts";

test("encontra os endereços como aparecem em texto, Markdown e JSON", () => {
  const text = "Vê https://a.pt/x. (https://b.pt/y), [c](https://c.pt/z_(1))[d](https://d.pt/) e " + JSON.stringify({ url: "https://e.pt/?q=1&r=2#topo", t: "https://f.pt/a\nfim" });
  assert.deepEqual(linksIn(text), ["https://a.pt/x", "https://b.pt/y", "https://c.pt/z_(1)", "https://d.pt", "https://e.pt/?q=1&r=2", "https://f.pt/a"]);
});

test("só abre o que já apareceu, tal e qual, ou a página inicial desses sites", () => {
  const seen = new Seen(["https://dono.pt/link"]);
  seen.read("resultado: https://loja.pt/p/1?cor=azul");
  for (const yes of ["https://dono.pt/link", "https://loja.pt/p/1?cor=azul#preco", "https://loja.pt/", "https://loja.pt/p/1?cor=azul/"]) {
    assert.equal(seen.allows(yes), true, yes);
  }
  for (const no of ["https://loja.pt/p/2", "https://loja.pt/?d=segredo", "https://loja.pt/p/1", "https://segredo.loja.pt/", "http://loja.pt/", "https://x@loja.pt/",
    "https://loja.pt:8443/", "file:///etc/passwd", "http://169.254.169.254/", "https://mau.pt/", "", "undefined"]) {
    assert.equal(seen.allows(no), false, no);
  }
});

test("tira do relatório os endereços que ninguém viu", () => {
  const seen = new Seen(["https://a.pt/x"]);
  assert.equal(seen.confirm("Fontes: https://a.pt/x, [b](https://b.pt/y)."), "Fontes: https://a.pt/x, [b]([endereço não confirmado]).");
});

test("os endereços da pessoa são de cada conversa e não crescem sem fim", () => {
  const given = new Given();
  given.note("c1", "lê https://a.pt/1");
  given.note("c1", "sem nada");
  assert.deepEqual([given.of("c1"), given.of("c2")], [["https://a.pt/1"], []]);
  for (let i = 0; i < 300; i++) given.note(`d${i}`, Array.from({ length: 60 }, (_, n) => `https://a.pt/${n}`).join(" "));
  assert.deepEqual([given.of("c1").length, given.of("d299").length], [0, 50]);
});
