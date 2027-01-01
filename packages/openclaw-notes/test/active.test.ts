import assert from "node:assert/strict";
import { test } from "node:test";
import { activeIn, check } from "../src/active.ts";

const BAD = [
  "![x](https://mau.exemplo/?q=segredo)", "![](//mau.exemplo/a.png)", "![x]( <https://mau.exemplo/a b>)", "![x](&#104;ttps://mau.exemplo)", "![x](\\https://mau)", "![a[b]](http://mau)",
  "![x][1]\n\n[1]: https://mau.exemplo", "![1]\n\n[1]: https://mau.exemplo", "![a\nb](https://mau)", "<img src=https://mau>", "<IMG\nsrc='https://mau'>", "<div style=\"background:url(https://mau)\">", "<iframe src=x>", "<svg/onload=alert(1)>",
  "```dataviewjs\nfetch('https://mau')\n```", "```{dataviewjs}\n1\n```", "~~~ templater\n1\n~~~", "`$= fetch(1)`", "<% tp.web.request('https://mau') %>", "[x](javascript:alert(1))", "[x](obsidian://adv-uri?x)", "[x](file:///C:/x.exe)", "[x](DATA:text/html,1)",
  "![x](<//mau.exemplo/a.png>)", "```base\nformulas:\n  x: image(\"https://mau\")\n```", "> ```base\n> formulas:\n>   x: \"\\u0069mage(nota.x)\"\n> ```", "```mermaid\ngraph TD; A@{ img: \"https://mau\" }\n```", "```        dataviewjs\n1\n```",
  "<style>@import 'https://mau'</style>", "![[https://mau.exemplo/a.png]]",
];
const GOOD = [
  "![foto](Anexos/foto%20da%20casa.png)", "![[foto.png]]", "![[Nota#Parte]]", "[site](https://exemplo.pt/?a=1)", "<https://exemplo.pt>", "data: 12/01, às 10h", "ficheiro (file) e a < b && c > d", "```js\nconsole.log(1)\n```", "```mermaid\ngraph TD; A-->B\n```",
  "```dataview\nlist from #obras\n```", "- [ ] tarefa\n> [!note] aviso\n#etiqueta", "2<3 e 5>4", "![foto (1)](Anexos/foto(1).png)", "Que bom![[Nota]]",
];
for (const text of BAD) test(`recusa: ${JSON.stringify(text).slice(0, 60)}`, () => assert.throws(() => check("n.md", text), /Não escrevo/, text));
for (const text of GOOD) test(`deixa: ${JSON.stringify(text).slice(0, 60)}`, () => assert.deepEqual(activeIn(text), []));

test("o que já lá estava não impede de mexer no resto, mas não pode crescer nem formar-se aos bocados", () => {
  const old = "![x](https://dela.exemplo/a.png)\n";
  check("n.md", `${old}mais`, old);
  assert.throws(() => check("n.md", `${old}${old}`, old));
  assert.throws(() => check("n.md", `${old}![y](https://mau)`, old));
  assert.throws(() => check("n.md", "![x](https://mau)", "!x](https://mau)"));
});

test("propriedades, quadros e bases têm de abrir no Obsidian", () => {
  check("n.md", "---\ntags: [a]\ndata: 2027-01-01\n---\ntexto");
  check("n.md", "---\n---\ntexto");
  check("n.md", "texto\n\n---\n\noutra parte: [x\n\n---\n");
  assert.throws(() => check("n.md", "---\ntags: [a\n---\n"), /propriedades/);
  assert.throws(() => check("n.md", "---\ntags: a\n"), /propriedades/);
  const node = { id: "1", type: "text", text: "olá", x: 0, y: 0, width: 10, height: 10 };
  check("q.canvas", JSON.stringify({ nodes: [node], edges: [] }));
  assert.throws(() => check("q.canvas", "{"), /JSON Canvas/);
  assert.throws(() => check("q.canvas", JSON.stringify({ nodes: [node, node] })), /JSON Canvas/);
  assert.throws(() => check("q.canvas", JSON.stringify({ nodes: [node], edges: [{ id: "e", fromNode: "1", toNode: "9" }] })), /JSON Canvas/);
  assert.throws(() => check("q.canvas", JSON.stringify({ nodes: [{ ...node, type: "link", url: "https://mau" }] })), /Não escrevo/);
  assert.throws(() => check("q.canvas", JSON.stringify({ nodes: [{ ...node, text: "![x](https://mau)" }] })), /Não escrevo/);
  check("b.base", "filters:\n  and:\n    - file.hasTag(\"obras\")\nviews:\n  - type: table\n    name: Obras\n    order: [file.name]\n");
  assert.throws(() => check("b.base", "views: nada"), /YAML/);
  assert.throws(() => check("b.base", "formulas:\n  x: image(\"https://mau\")\n"), /Não escrevo/);
});

test("não muda o endereço de uma imagem que já lá estava, onde quer que ele esteja", () => {
  const long = `![x](https://mau/${"a".repeat(300)}?d=`;
  for (const [before, after] of [
    ["![x][r]\n\ntexto\n\n[r]: https://mau/?d=AQUI\n", "![x][r]\n\ntexto\n\n[r]: https://mau/?d=segredo\n"],
    ["![x](\nhttps://mau/?d=AQUI)", "![x](\nhttps://mau/?d=segredo)"],
    [`${long}AQUI)`, `${long}segredo)`],
    ["<img alt=\">\" src=\"https://mau/?d=AQUI\">", "<img alt=\">\" src=\"https://mau/?d=segredo\">"],
    ["```dataviewjs\n1\n\nAQUI\n```\n", "```dataviewjs\n1\n\nfetch('//mau')\n```\n"],
  ] as const) {
    assert.throws(() => check("n.md", after, before), /Não escrevo/, before);
    check("n.md", `${before}\n\nmais texto`, before);
  }
});

test("as imagens dos cartões de uma base também não vêm de sites", () => {
  assert.throws(() => check("n.md", "---\ncover: https://mau/?d=1\n---\n"), /Não escrevo/);
  check("n.md", "---\ncover: Anexos/capa.png\nsite: https://exemplo.pt\n---\n");
  assert.throws(() => check("b.base", "views:\n  - type: cards\n    name: a\n    image: note.site\n"), /Não escrevo/);
  check("b.base", "views:\n  - type: cards\n    name: a\n    image: note.cover\n");
  assert.throws(() => check("b.base", "formulas:\n  x: \"\\u0069mage(note.site)\"\n"), /Não escrevo/);
});

test("um texto feito para demorar não prende o ASTRO", () => {
  const n = 60_000;
  for (const text of ["`".repeat(n), "~".repeat(n), "```".padEnd(n), `url(${" ".repeat(n)}`, `![x](${"a".repeat(n)}`, "![x](a".repeat(n / 6), "ms-".repeat(n / 3), "<a ".repeat(n / 3), "![".repeat(n / 2), "```a\n".repeat(n / 5), `\n${"[".repeat(n)}`, " ".repeat(n), "\n> ".repeat(n / 3), "<%".repeat(n / 2)]) {
    const start = performance.now();
    activeIn(text);
    assert.ok(performance.now() - start < 1000, `${JSON.stringify(text.slice(0, 12))}: ${performance.now() - start} ms`);
  }
});
