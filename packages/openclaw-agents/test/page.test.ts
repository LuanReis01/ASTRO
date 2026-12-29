import assert from "node:assert/strict";
import { test } from "node:test";
import { pageText } from "../src/page.ts";

const BASE = "https://loja.pt/x/";

test("fica o texto que uma pessoa leria, com os endereços das ligações", () => {
  assert.equal(pageText(`<html><head><title>Loja &amp; Cia</title><style>p{}</style></head><body><nav><a href="/menu">Menu</a></nav><!-- nota <p>não</p> -->
    <h1>Aspirador X</h1><p>Custa 199&nbsp;&euro;,\n com <a href="ficha?a=1&amp;b=2">ficha</a>.</p><SCRIPT>if (a < b) "<p>não</p>"</SCRIPT>
    <a href="javascript:x()">comprar</a><footer>não</footer></body></html>`, BASE),
  "Loja & Cia\nAspirador X\nCusta 199 €, com ficha (https://loja.pt/x/ficha?a=1&b=2).\ncomprar");
});

test("uma página torta não perde o texto nem prende o ASTRO", () => {
  assert.equal(pageText("<nav><p>um<p>dois &#99999999; <b", BASE), "um\ndois &#99999999;");
  const start = Date.now();
  for (const piece of ["<nav>", "<a href=\"", "<!--", "<", "<title ", "&#", "<script ", "<a href = "]) pageText(piece.repeat(2_000_000 / piece.length), BASE);
  assert.ok(Date.now() - start < 4_000, `${Date.now() - start} ms`);
});
