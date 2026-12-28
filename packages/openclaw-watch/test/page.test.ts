import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { amountOf, readPage } from "../src/page.ts";
import { isMet, newsOf, type Watch } from "../src/watches.ts";
import { createGuard } from "../src/guard.ts";
import { shop } from "./fake.ts";

describe("ler uma página", () => {
  for (const [written, amount] of [["1.299,00", 1299], ["1,299.00", 1299], ["49.9", 49.9], ["€ 49,90", 49.9], ["1.299", 1299], ["1.234.567", 1234567], ["0.999", 0.999], [49.9, 49.9], ["grátis", undefined], [0, undefined], [null, undefined]] as const) {
    test(`preço ${written}`, () => assert.equal(amountOf(written), amount));
  }
  test("preço e estoque dos dados para motores de busca", () => {
    const page = readPage(shop("279.99", "InStock"));
    assert.deepEqual(page.price, { amount: 279.99, currency: "EUR" });
    assert.equal(page.inStock, true);
    assert.equal(readPage(shop("279.99", "OutOfStock")).inStock, false);
  });
  test("o primeiro produto, e não as sugestões", () => {
    const page = readPage(`<script type='application/ld+json'>[{"@type":"Product","offers":[{"price":20,"priceCurrency":"EUR"},{"price":15,"priceCurrency":"EUR"}]},{"@type":"Product","offers":{"price":1}}]</script>`);
    assert.equal(page.price?.amount, 15);
  });
  test("variantes e ofertas agregadas", () => {
    assert.equal(readPage(`<script type="application/ld+json">{"@type":"ProductGroup","hasVariant":[{"offers":{"price":"30"}},{"offers":{"@type":"AggregateOffer","lowPrice":"25"}}]}</script>`).price?.amount, 25);
  });
  test("marcas na página, com dados estragados pelo meio", () => {
    const page = readPage(`<script type="application/ld+json">{estragado</script><meta property="product:price:amount" content="19,90"><meta property="product:price:currency" content="eur"><link itemprop="availability" href="http://schema.org/OutOfStock">`);
    assert.deepEqual(page.price, { amount: 19.9, currency: "EUR" });
    assert.equal(page.inStock, false);
  });
  test("texto sem acentos nem código", () => {
    const page = readPage(`<script>"inscrições abertas"</script><p>As <b>inscri&#231;&#245;es</b>\n est&atilde;o&nbsp;Fechadas</p>`);
    assert.ok(page.has("INSCRICOES"));
    assert.ok(!page.has("inscrições abertas"));
    assert.equal(page.price, undefined);
  });
  test("uma página enorme e torta não prende o ASTRO", () => {
    const started = Date.now();
    readPage("<script ".repeat(100_000) + "<!--".repeat(100_000) + "<a name=".repeat(100_000));
    assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
  });
});

describe("vigia", () => {
  const price = { wanted: "price_below", price: 250, currency: "EUR", phrase: null } as const;
  test("preço", () => {
    assert.equal(isMet(price, readPage(shop("279.99", "InStock"))), false);
    assert.equal(isMet(price, readPage(shop("249.99", "InStock"))), true);
    assert.throws(() => isMet(price, readPage("<p>Confirme que não é um robô</p>")), /preço/);
    assert.throws(() => isMet({ ...price, currency: "USD" }, readPage(shop("9", "InStock"))), /moeda/);
  });
  test("estoque e texto", () => {
    assert.throws(() => isMet({ ...price, wanted: "in_stock" }, readPage("<p>Olá</p>")), /estoque/);
    const phrase = { wanted: "text_appears", price: null, currency: null, phrase: "Inscrições abertas" } as const;
    assert.equal(isMet(phrase, readPage("<p>inscricoes  abertas</p>")), true);
    assert.equal(isMet(phrase, readPage(shop("1", "InStock"))), false);
    assert.throws(() => isMet(phrase, readPage("<div id=root></div>")), /vazia/);
  });
  test("o que a pessoa ouve", () => {
    const watch = { label: "Fone Sony", ...price, lastPrice: 249.99, ended: "hit" } as unknown as Watch;
    assert.match(newsOf(watch), /^Fone Sony: o preço baixou para €\s249,99\.$/);
  });
});

describe("autorização da vigia", () => {
  const url = "https://loja.example/fone";
  const guard = (exposed: boolean) => createGuard(async () => exposed, () => [url]);
  const call = (params: object, over: object = {}) => ({ toolName: "astro_watch", params: { action: "add", url, ...params }, toolCallId: "t", runId: "r", sessionId: "s", sessionKey: "k", senderIsOwner: true, ...over });
  test("um endereço que a pessoa escreveu não pergunta", async () => assert.equal(await guard(false)(call({})), undefined));
  test("um endereço do modelo pergunta", async () => assert.ok((await guard(false)(call({ url: `${url}?segredo=1` })))?.requireApproval));
  test("depois de conteúdo externo pergunta", async () => {
    assert.ok((await guard(true)(call({})))?.requireApproval);
    assert.ok((await guard(true)(call({ action: "remove" })))?.requireApproval);
  });
  test("ver a lista é livre, e só o dono mexe", async () => {
    assert.equal(await guard(true)(call({ action: "list" })), undefined);
    assert.equal((await guard(false)(call({}, { senderIsOwner: false })))?.block, true);
  });
});
