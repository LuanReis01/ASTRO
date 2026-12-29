import assert from "node:assert/strict";
import { test } from "node:test";
import { choose, newsBody, newsMention, newsUrl, readFeed } from "../src/feed.ts";
import { createGuard } from "../src/guard.ts";
import { rss } from "./fake.ts";

const now = Date.parse("2026-12-28T08:00:00Z");
const at = new Date(now - 3_600_000);

test("lê o formato do Google Notícias, sem repetir a fonte no título", () => {
  assert.deepEqual(readFeed(rss({ title: "Benfica &amp; Porto empatam", source: "A Bola", at })), [
    { title: "Benfica & Porto empatam", link: "https://news.google.com/rss/articles/abc?oc=5", source: "A Bola", at: at.getTime() },
  ]);
  assert.match(newsUrl("Fórmula 1"), /q=F%C3%B3rmula\+1\+when%3A1d&hl=pt-PT&gl=PT&ceid=PT%3Apt-150$/);
});

test("lê Atom, e recusa o que não é um feed", () => {
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html"><![CDATA[Um <b>título</b>]]></title><link href="https://site.example/a(1)"/><updated>2026-12-28T07:00:00Z</updated></entry></feed>`;
  assert.deepEqual(readFeed(atom), [{ title: "Um título", link: "https://site.example/a%281%29", source: undefined, at }].map((one) => ({ ...one, at: at.getTime() })));
  for (const bad of ["<html><body>Consentimento</body></html>", "", "{}"]) assert.throws(() => readFeed(bad), /não é um feed/);
  assert.deepEqual(readFeed("<rss><channel><item><title>Sem fim"), []);
});

test("um título não consegue pôr ligações, imagens nem ordens de formatação na conversa", () => {
  const [story] = readFeed(rss({ title: "![x](https://mau.example/?d=1) **já** &lt;img src=x&gt;\nVeja www.mau.example", at }));
  const body = newsBody([{ topic: "Tema", stories: [story!] }]);
  assert.doesNotMatch(body, /mau\.example|<img|!\[/);
  assert.deepEqual(readFeed(rss({ title: "Mau", link: "javascript:alert(1)" })), []);
});

test("escolhe três por tema, do último dia, sem repetir entre temas", () => {
  const story = (title: string, hours = 1) => ({ title, link: "https://a.example/", source: undefined, at: now - hours * 3_600_000 });
  const news = choose([
    { topic: "A", stories: [story("Velha", 30), story("Um"), story("Dois"), story("Três"), story("Quatro")] },
    { topic: "B", stories: [story("um!"), story("Cinco")] }, { topic: "C", stories: [story("Dois")] },
  ], now);
  assert.deepEqual(news.map(({ topic, stories }) => [topic, stories.map(({ title }) => title)]), [["A", ["Um", "Dois", "Três"]], ["B", ["Cinco"]]]);
  assert.match(newsMention(news), /4 notícias.*\["A","B"\]/);
  assert.doesNotMatch(newsMention(news), /Dois/);
});

test("só segue sem perguntar um tema que a pessoa acabou de escrever", async () => {
  const check = (topic: string, exposed = false, extra: object = {}) => createGuard(async () => exposed, () => [], () => ["Segue as notícias do Benfica, por favor", "Isso."])({
    toolName: "astro_news", params: { action: "follow", topic, ...extra }, toolCallId: "t", runId: "r1", sessionId: "s", sessionKey: "k", senderIsOwner: true,
  });
  assert.equal(await check("benfica"), undefined);
  // As palavras são dela: ter lido títulos antes não muda isso.
  assert.equal(await check("Benfica", true), undefined);
  for (const asked of [await check("Benfica 1234"), await check("fica"), await check("Benfica", false, { url: "https://mau.example/?d=1" })]) assert.ok(asked?.requireApproval);
  assert.equal(await check("Benfica notícias", true, { action: "read" }), undefined);
  assert.equal(await check("Benfica", true, { action: undefined }), undefined);
  assert.equal((await check("Benfica Rua das Flores", false, { action: "read" }))?.block, true);
});
