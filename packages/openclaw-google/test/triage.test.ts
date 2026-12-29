import assert from "node:assert/strict";
import { test } from "node:test";
import { startFakeGoogle } from "../../../tests/integration/fake-google.ts";
import { Account, hosts } from "../src/account.ts";
import { Mail } from "../src/mail.ts";
import { bodyOf, mentionOf, readItems, senderOf, triage, withoutLinks } from "../src/triage.ts";

const MAILS = [
  { id: "abcdef01", from: "Ana <ana@example.com>", subject: "Jantar" },
  { id: "abcdef02", from: '"Mau](https://mau.example) *x*" <mau@example.com>', subject: "Olha ![x](https://mau.example/a.png)" },
];
const say = (...items: object[]) => JSON.stringify({ items });

test("só ficam e-mails que existem, com o remetente do Gmail e não o do modelo", () => {
  const items = readItems(`Aqui está: ${say(
    { id: "abcdef01", from: "Banco", why: "Quer saber a hora", reply: "Pode ser às 20h." },
    { id: "abcdef01", why: "Outra vez" }, { id: "inventado", why: "Não existe" }, { id: "abcdef02" }, null as never,
  )}`, MAILS);
  assert.deepEqual(items, [{ id: "abcdef01", from: "Ana <ana@example.com>", subject: "Jantar", why: "Quer saber a hora", reply: "Pode ser às 20h." }]);
  assert.throws(() => readItems("não sei", MAILS), /JSON/);
  assert.throws(() => readItems("{}", MAILS), /lista/);
});

test("uma resposta grande demais não se corta: fica sem ela", () => {
  assert.equal(readItems(say({ id: "abcdef01", why: "x", reply: "a".repeat(2_001) }), MAILS)[0]?.reply, undefined);
});

test("o que aparece na conversa não leva endereços nem imagens escritos por outros", () => {
  const body = bodyOf(readItems(say({ id: "abcdef02", why: "Veja https://mau.example/?d=1 já", reply: "Olá\n![a](https://mau.example/b)" }), MAILS));
  assert.doesNotMatch(body, /mau\.example|!\[/);
  assert.match(body, /responde ao 1/);
  assert.equal(senderOf("Ana <ana@example.com>"), "Ana");
  assert.equal(senderOf("ana@example.com"), "ana@example.com");
});

test("nem um endereço disfarçado chega à página como ligação", () => {
  for (const text of [
    "[ver][1]\n\n[1]: //mau.example/a", "[ver]\n\n[ver]: https://mau.example", "https&#58;//mau.example/a", "https&amp;#58;//mau.example", "https&colon;//mau.example",
    "ftp://mau.example/a", "HTTPS://mau.example", "https\\://mau.example", "\\[ver](https\\://mau.example/a)", "[a](x)//mau.example", "[a\\]b](//mau.example)", "<https://mau.example>", "www.mau.example",
  ]) assert.doesNotMatch(withoutLinks(text), /mau\.example|&#|[[\]<>]/, text);
  assert.equal(withoutLinks("www&#46;mau.example"), "www#46;mau.example");
  assert.equal(withoutLinks("Às 20h e/ou às 21h: P&D, 50% (talvez)"), "Às 20h e/ou às 21h: P&D, 50% (talvez)");
});

test("a menção na conversa só leva números", () => {
  const text = mentionOf(readItems(say({ id: "abcdef01", why: "Segredo", reply: "Sim" }), MAILS));
  assert.match(text, /1 precisa do usuário, 1 com resposta pronta/);
  assert.doesNotMatch(text, /Ana|Jantar|Segredo/);
});

test("lê os e-mails por ler, sem promoções, e sem e-mails não gasta um pedido", async () => {
  for (const mails of [[{ id: "abcdef01", from: "Ana <ana@example.com>", subject: "Jantar", text: "A que horas? ".repeat(400) }], []]) {
    const google = await startFakeGoogle({ mails });
    try {
      const mail = new Mail(new Account({ clientId: google.env.ASTRO_GOOGLE_ID, clientSecret: google.env.ASTRO_GOOGLE_SECRET, refreshToken: google.env.ASTRO_GOOGLE_TOKEN }, hosts(google.url)), "Europe/Lisbon");
      const asked: string[] = [];
      const items = await triage(mail, async (_, message) => { asked.push(message); return say({ id: "abcdef01", why: "Quer a hora" }); }, new AbortController().signal);
      assert.equal(items.length, mails.length);
      assert.equal(asked.length, mails.length);
      assert.ok(asked.every((message) => message.length < 2_000));
      assert.match(decodeURIComponent(google.asked[0]!), /is:unread.*-category:promotions/);
    } finally {
      await google.stop();
    }
  }
});
