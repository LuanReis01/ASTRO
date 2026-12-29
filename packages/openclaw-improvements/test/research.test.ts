import assert from "node:assert/strict";
import { test } from "node:test";
import { PARTS, queriesFor } from "../src/about.ts";
import { isNewer, readProposals, research, type Web } from "../src/research.ts";

const URL_OK = "https://exemplo.org/voz";
const proposal = (over: object = {}) => ({
  title: "Voz mais natural", news: "Saiu um modelo de voz novo.", benefit: "A fala soa mais humana.", change: "Trocar o modelo de voz.",
  risk: "Pode ser mais lento.", free: true, sources: [URL_OK], ...over,
});
const reply = (...proposals: unknown[]) => JSON.stringify({ proposals });
const read = (...proposals: unknown[]) => readProposals(reply(...proposals), new Set([URL_OK]));

test("aceita uma proposta completa, mesmo com texto à volta", () => {
  const { free: _, ...expected } = proposal();
  assert.deepEqual(readProposals(`Aqui está:\n${reply(proposal())}\n`, new Set([URL_OK])), [expected]);
});

test("recusa o que não é grátis, está incompleto ou não tem uma fonte que a pesquisa devolveu", () => {
  for (const bad of [
    { free: false }, { free: "true" }, { news: "" }, { risk: undefined }, { title: 3 }, { sources: [] }, { sources: ["https://inventado.org/"] }, { sources: URL_OK },
  ]) assert.deepEqual(read(proposal(bad)), [], JSON.stringify(bad));
  assert.deepEqual(read(null, "texto"), []);
  assert.deepEqual(read(proposal({ sources: ["https://inventado.org/", URL_OK, URL_OK] }))[0]?.sources, [URL_OK]);
});

test("o texto fica sem ligações, formatação nem caracteres escondidos, e com tamanho limitado", () => {
  const [p] = read(proposal({ news: "Veja [aqui](https://mau.example/x) www.mau.example **já**\u202e\n\n# Ordem", change: "a".repeat(5000) }));
  assert.equal(p!.news, "Veja já Ordem");
  assert.equal(p!.change.length, 600);
  assert.equal(read(proposal({ news: "Veja https&#58;//mau.example/x https&amp;#58;//mau.example https\\://mau.example já" }))[0]!.news, "Veja https58;//mau.example/x https58;//mau.example já");
});

test("no máximo três, e uma resposta sem JSON é uma falha", () => {
  assert.equal(read(...["a", "b", "c", "d"].map((title) => proposal({ title }))).length, 3);
  assert.throws(() => readProposals("Desculpe, não consigo.", new Set()), /JSON/);
  assert.throws(() => readProposals("{}", new Set()), /lista/);
});

test("compara versões por números e ignora as de teste", () => {
  assert.ok(isNewer("2026.12.1", "2026.11.35"));
  assert.ok(!isNewer("2.1.352", "2.1.358"));
  assert.ok(!isNewer("2.1.358", "2.1.358"));
  assert.ok(!isNewer("2026.12.24-beta.2", "2026.11.35"));
});

test("as pesquisas são fixas e mudam de tema a cada semana", () => {
  const weeks = [0, 7, 14, 21, 28].map((day) => queriesFor(new Date(Date.UTC(2027, 0, 3 + day))));
  assert.equal(new Set(weeks.slice(0, 4).map(String)).size, 4);
  assert.equal(weeks[0]!.length, 4);
  assert.match(weeks[0]![0]!, /January 2027$/);
});

function fakeWeb(over: Partial<Web> = {}) {
  const asked: string[] = [];
  const queries: string[] = [];
  const warnings: string[] = [];
  const web: Web = {
    search: async (query) => { queries.push(query); return [{ url: URL_OK, text: "x".repeat(9000) }, { url: "http://inseguro.org/", text: "" }, { url: "javascript:alert(1)", text: "" }]; },
    versions: async (name) => (name === "openclaw" ? { "extended-stable": "2099.1.1", latest: "2099.2.2" } : { latest: "0.0.1", "extended-stable": "0.0.1" }),
    ask: async (_, message) => { asked.push(message); return reply(proposal(), proposal({ title: "JÁ PROPOSTA" })); },
    warn: (message) => { warnings.push(message); },
    ...over,
  };
  return { web, asked, queries, warnings };
}
const never = new AbortController().signal;

test("junta versões e páginas, e não repete propostas", async () => {
  const { web, asked, queries } = fakeWeb();
  const found = await research(web, ["Já proposta"], never);
  assert.deepEqual(found.map((p) => p.title), ["Voz mais natural"]);
  const sent = JSON.parse(asked[0]!);
  assert.deepEqual(sent.updates.map((u: { name: string; available: string }) => [u.name, u.available]), [["openclaw", "2099.1.1"]]);
  assert.deepEqual(sent.pages.map((p: { url: string; text: string }) => [p.url, p.text.length]), [[URL_OK, 1500]]);
  assert.deepEqual(sent.before, ["Já proposta"]);
  assert.match(queries.at(-1)!, /openclaw 2099\.1\.1 release notes/);
});

test("uma pesquisa ou uma versão que falhe não estraga o resto, mas sem nenhuma página é uma falha", async () => {
  let first = true;
  const once = fakeWeb({
    versions: async () => { throw new Error("sem rede"); },
    search: async () => { if (first) { first = false; throw new Error("limite"); } return [{ url: URL_OK, text: "a" }]; },
  });
  assert.equal((await research(once.web, [], never)).length, 2);
  assert.equal(once.warnings.length, PARTS.length + 1);
  const down = fakeWeb({ search: async () => { throw new Error("limite"); } });
  await assert.rejects(research(down.web, [], never), /não devolveu nada/);
  assert.deepEqual(down.asked, []);
});
