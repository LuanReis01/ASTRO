import assert from "node:assert/strict";
import { test } from "node:test";
import { gather, lookAhead, rank, type Found, type Web } from "../src/ahead.ts";
import { Seen } from "../src/links.ts";
import type { Run } from "../src/runs.ts";

const found = (url: string): Found => ({ title: url, url, text: "trecho" });
const newRun = (links: string[] = []): Run => ({ agent: "pesquisa", seen: new Seen(links), calls: new Map(), texts: new Map(), offline: false, turns: 0 });
const TEXT = "Texto da página. ".repeat(10);
const web = (over: Partial<Web> = {}): Web => ({ search: async (query) => [found(`https://${query}.pt/a`)], open: async () => TEXT, failed: () => {}, refuses: () => false, ...over });

const read = async (over: Partial<Web>, run: Run, searches: string[], pages: string[] = []) =>
  (await gather(web(over), run, { searches, pages, mayOpen: true, signal: undefined })).pages;

test("ordena os resultados, um de cada pesquisa de cada vez, sem repetir", () => {
  assert.deepEqual(rank([
    [found("https://a.pt/1"), found("https://www.a.pt/2"), found("https://d.pt/")],
    [found("https://a.pt/1#x"), found("http://sem-cifra.pt/"), found("https://c.pt/")],
  ]), ["https://a.pt/1", "https://www.a.pt/2", "https://d.pt/", "https://c.pt/"]);
});

const RESULTS = ["a.pt/1", "www.a.pt/2", "a.pt/3", "b.pt/", "c.pt/", "d.pt/", "e.pt/", "f.pt/"].map((page) => found(`https://${page}`));

test("quando um site recusa, lê logo o resultado seguinte, sem ficar num só site", async () => {
  const run = newRun();
  const pages = await read({ search: async () => RESULTS, refuses: (url) => url.includes("b.pt"), open: async (url) => { if (url.includes("c.pt")) throw new Error("403"); return TEXT; } }, run, ["um"]);
  assert.deepEqual([...run.seen.opened].toSorted(), ["https://a.pt/1", "https://d.pt/", "https://e.pt/", "https://f.pt/", "https://www.a.pt/2"]);
  assert.deepEqual(pages.filter((page) => "failed" in page).map(({ url }) => url), ["https://c.pt/"]);
  // O que já se leu não se lê outra vez.
  assert.deepEqual((await read({ search: async () => RESULTS.slice(3), refuses: () => false }, run, ["dois"])).map(({ url }) => url), ["https://b.pt/", "https://c.pt/"]);
});

test("as páginas pedidas não esperam pelas pesquisas, e só se abrem as que já apareceram", async () => {
  const opened: string[] = [];
  const run = newRun(["https://dela.pt/a", "http://dela.pt/b", "https://recusa.pt/"]);
  const pages = await read({
    search: async () => { await new Promise((ok) => setTimeout(ok, 20)); assert.deepEqual(opened, ["https://dela.pt/a"]); return []; },
    open: async (url) => { opened.push(url); return "Curta."; }, refuses: (url) => url.includes("recusa"),
  }, run, ["um"], ["https://dela.pt/a", "https://mau.pt/?d=segredo", "http://dela.pt/b", "https://recusa.pt/", "javascript:alert(1)"]);
  assert.deepEqual(opened, ["https://dela.pt/a"]);
  assert.equal(pages.filter((page) => "failed" in page).length, 4);
  assert.ok(!run.seen.allows("https://mau.pt/?d=segredo"));
});

test("com quatro páginas lidas, uma presa não faz esperar o tempo todo", async () => {
  const start = Date.now();
  const stuck = (stop: AbortSignal) => new Promise<never>((_, fail) => stop.addEventListener("abort", () => fail(stop.reason)));
  // O teste não acaba enquanto a página estiver presa: o temporizador sozinho não segura o processo.
  const alive = setInterval(() => {}, 100);
  const pages = await read({ search: async () => RESULTS, open: (url, stop) => (url.includes("b.pt") ? stuck(stop) : Promise.resolve(TEXT)) }, newRun(), ["um"]);
  clearInterval(alive);
  assert.equal(pages.filter((page) => "text" in page).length, 4);
  assert.ok(Date.now() - start < 3_000);
});

test("há um limite de pesquisas e de páginas para o trabalho todo", async () => {
  const run = newRun();
  let n = 0;
  const over: Partial<Web> = { search: async () => Array.from({ length: 5 }, () => found(`https://s${++n}.pt/`)), open: async () => { throw new Error("x"); } };
  for (let i = 0; i < 5; i++) await read(over, run, [`a${i}`, `b${i}`, `c${i}`]);
  assert.deepEqual([...run.calls].toSorted(), [["pages", 20], ["web_search", 8]]);
});

test("pesquisa e abre tudo ao mesmo tempo, e conta como trabalho do agente", async () => {
  const run = newRun();
  let [now, most] = [0, 0];
  const slow = <T>(value: T) => async () => { most = Math.max(most, ++now); await new Promise((ok) => setTimeout(ok, 20)); now--; return value; };
  const text = await lookAhead(web({ open: slow(TEXT) }), run, "x", ["um", "dois", "tres", "quatro"], true, undefined);
  assert.equal(most, 3);
  assert.deepEqual([...run.calls], [["web_search", 3], ["pages", 3]]);
  assert.deepEqual([...run.seen.opened].toSorted(), ["https://dois.pt/a", "https://tres.pt/a", "https://um.pt/a"]);
  assert.equal(JSON.parse(text!).pages[0].text, TEXT);
});

test("um endereço que a pessoa não escreveu não se abre, mesmo que esteja no pedido", async () => {
  const opened: string[] = [];
  const open = async (url: string) => { opened.push(url); return TEXT; };
  await lookAhead(web({ open }), newRun(["https://dela.pt/a"]), "Leia https://dela.pt/a e https://mau.pt/?d=segredo", [], true, undefined);
  assert.deepEqual(opened, ["https://dela.pt/a"]);
});

test("o que falha não impede o resto, e sem nada o agente começa do zero", async () => {
  const failed: string[] = [];
  const run = newRun();
  const text = await lookAhead(web({ open: async (url) => { if (url.includes("um")) throw new Error("x"); return TEXT; }, failed: (url) => failed.push(url) }), run, "x", ["um", "dois"], true, undefined);
  assert.deepEqual(failed, ["https://um.pt/a"]);
  assert.deepEqual([...run.seen.opened], ["https://dois.pt/a"]);
  assert.match(text!, /"url":"https:\/\/um\.pt\/a","failed":"não abriu/);
  assert.equal(await lookAhead(web({ search: async () => { throw new Error("x"); } }), newRun(), "x", ["um"], true, undefined), undefined);
});

test("para um modelo que não pode abrir páginas, só pesquisa", async () => {
  const text = await lookAhead(web({ open: async () => assert.fail("abriu") }), newRun(), "x", ["um"], false, undefined);
  assert.equal(JSON.parse(text!).pages, undefined);
});
