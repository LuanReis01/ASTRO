import assert from "node:assert/strict";
import { test } from "node:test";
import { choose, lookAhead, type Found, type Web } from "../src/ahead.ts";
import { Seen } from "../src/links.ts";
import type { Run } from "../src/runs.ts";

const found = (url: string): Found => ({ title: url, url, text: "trecho" });
const newRun = (links: string[] = []): Run => ({ agent: "pesquisa", seen: new Seen(links), calls: new Map(), texts: new Map(), offline: false, documents: undefined });
const TEXT = "Texto da página. ".repeat(10);
const web = (over: Partial<Web> = {}): Web => ({ search: async (query) => [found(`https://${query}.pt/a`)], open: async () => TEXT, failed: () => {}, ...over });

test("escolhe os melhores de cada pesquisa, sem repetir nem ficar num só site", () => {
  assert.deepEqual(choose(["https://pedido.pt/x"], [
    [found("https://a.pt/1"), found("https://www.a.pt/2"), found("https://a.pt/3"), found("https://d.pt/")],
    [found("https://a.pt/1#x"), found("http://sem-cifra.pt/"), found("https://c.pt/")],
  ]), ["https://pedido.pt/x", "https://a.pt/1", "https://www.a.pt/2", "https://c.pt/", "https://d.pt/"]);
});

test("pesquisa e abre tudo ao mesmo tempo, e conta como trabalho do agente", async () => {
  const run = newRun();
  let [now, most] = [0, 0];
  const slow = <T>(value: T) => async () => { most = Math.max(most, ++now); await new Promise((ok) => setTimeout(ok, 20)); now--; return value; };
  const text = await lookAhead(web({ open: slow(TEXT) }), run, "x", ["um", "dois", "tres", "quatro"], true, undefined);
  assert.equal(most, 3);
  assert.deepEqual([...run.calls], [["web_search", 3], ["web_fetch", 3]]);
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
  assert.match(text!, /"url":"https:\/\/um\.pt\/a","failed":true/);
  assert.equal(await lookAhead(web({ search: async () => { throw new Error("x"); } }), newRun(), "x", ["um"], true, undefined), undefined);
});

test("para um modelo que não pode abrir páginas, só pesquisa", async () => {
  const text = await lookAhead(web({ open: async () => assert.fail("abriu") }), newRun(), "x", ["um"], false, undefined);
  assert.equal(JSON.parse(text!).pages, undefined);
});
