import assert from "node:assert/strict";
import { test } from "node:test";
import { cite, isQuoted, readFindings, readJson, textOf } from "../src/long.ts";

test("uma citação só conta se estiver na página, sem ligar a linhas, acentos e pontuação", () => {
  const page = textOf({ content: [{ type: "text", text: '{"text":"O aspirador X\\ncusta 199 euros,\\ncom saco."}' }] });
  assert.ok(isQuoted("aspirador X custa 199 euros com saco", page));
  assert.ok(!isQuoted("aspirador X custa 19 euros com saco", page));
  assert.ok(!isQuoted("custa 199", page), "curta demais para provar algo");
  assert.ok(!isQuoted("rador X custa 199", page), "a meio de uma palavra");
  assert.ok(!isQuoted("aspirador X custa 199 euros", undefined));
});

test("lê o último bloco JSON, e nada do que não for JSON", () => {
  assert.deepEqual(readJson('Aqui vai:\n```json\n["a"]\n```\ne corrijo\n```json\n["b"]\n```'), ["b"]);
  assert.deepEqual(readJson('Pronto: [{"claim":"x"}].'), [{ claim: "x" }]);
  assert.equal(readJson("Não encontrei nada."), undefined);
});

test("uma descoberta de uma página que não se abriu fica por confirmar", () => {
  const texts = new Map([["https://loja.pt/x", "Custa 199 euros em Portugal"]]);
  const found = readFindings(JSON.stringify([
    { claim: "Custa 199", url: "https://loja.pt/x/", quote: "Custa 199 euros" },
    { claim: "É o melhor", url: "https://outra.pt", quote: "Custa 199 euros" },
    { claim: "Sem endereço", quote: "x" }, { claim: "Mau", url: "javascript:alert(1)" }, null,
  ]), { texts });
  assert.deepEqual(found.map(({ claim, confirmed }) => [claim, confirmed]), [["Custa 199", true], ["É o melhor", false]]);
});

test("as fontes são as do código: um número inventado não passa, nem um endereço", () => {
  assert.equal(cite("Custa 199 [1, 7]. Veja [aqui](https://mau.pt/?d=1) ou https://mau.pt.", ["https://loja.pt/x", "https://nao-citada.pt"]),
    "Custa 199 [[1]](https://loja.pt/x)[?]. Veja aqui ou\n\n**Fontes**\n\n1. https://loja.pt/x");
});
