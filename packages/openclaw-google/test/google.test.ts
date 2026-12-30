import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { CLIENT, startFakeGoogle } from "../../../tests/integration/fake-google.ts";
import { Account, hosts, takeCredentials } from "../src/account.ts";
import { Calendar, span } from "../src/calendar.ts";
import { byLabel } from "@astro/openclaw-documents/bridge";
import { attachable } from "../src/attachments.ts";
import { addressed, compose, Mail, plainOf, textOf } from "../src/mail.ts";
import { addDays, instantOf } from "../src/time.ts";

const ZONE = "Europe/Lisbon";
const own = { creator: { self: true }, organizer: { self: true } };
const timed = (id: string, summary: string, from: string, to: string, extra: object = own) => ({ id, summary, start: { dateTime: from }, end: { dateTime: to }, ...extra });

test("a hora local segue a mudança da hora", () => {
  assert.equal(instantOf("2026-12-28", "15:00", ZONE).toISOString(), "2026-12-28T15:00:00.000Z");
  assert.equal(instantOf("2027-07-01", "15:00", ZONE).toISOString(), "2027-07-01T14:00:00.000Z");
  assert.equal(instantOf("2027-03-28", "08:00", ZONE).toISOString(), "2027-03-28T07:00:00.000Z");
  assert.equal(instantOf("2026-12-28", "15:00", "America/Sao_Paulo").toISOString(), "2026-12-28T18:00:00.000Z");
  assert.throws(() => instantOf("2027-02-30", "15:00", ZONE), /inválida/);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("diz quando é, sem somar o dia a mais que o Google usa", () => {
  assert.equal(span({ date: "2026-12-28" }, { date: "2026-12-29" }, ZONE), "segunda-feira, 28 de dezembro de 2026, o dia todo");
  assert.match(span({ date: "2026-12-28" }, { date: "2026-12-31" }, ZONE), /^segunda-feira, 28 .* a quarta-feira, 30 /);
  assert.match(span({ dateTime: "2026-12-28T15:00:00Z" }, { dateTime: "2026-12-28T16:30:00Z" }, ZONE), /28 de dezembro de 2026 às 15:00 às 16:30$/);
});

test("lê o texto de um e-mail, em HTML e noutras codificações", () => {
  assert.equal(plainOf("<style>p{}</style><p>Ol&aacute; &amp; at&#233; j&#xE1;</p><script>x</script>"), "Ol&aacute; & até já\n");
  const data = (text: string, encoding: BufferEncoding = "utf8") => ({ data: Buffer.from(text, encoding).toString("base64url") });
  assert.equal(textOf({ mimeType: "multipart/alternative", parts: [
    { mimeType: "text/plain", body: data("Simples\r\n\r\n\r\n\r\nfim") }, { mimeType: "text/html", body: data("<b>HTML</b>") },
  ] }), "Simples\n\nfim");
  assert.equal(textOf({ mimeType: "text/html", body: data("<div>Só <b>HTML</b></div>") }), "Só HTML");
  assert.equal(textOf({ mimeType: "text/plain", headers: [{ name: "Content-Type", value: "text/plain; charset=iso-8859-1" }], body: data("Olá", "latin1") }), "Olá");
  assert.equal(textOf({ parts: [{ mimeType: "text/plain", filename: "a.txt", body: data("anexo") }] }), "");
});

test("um e-mail sai bem formado, e nada do que lá vai acrescenta destinatários", () => {
  const draft = { to: ["ana@example.com"], subject: "Olá, amanhã à tarde? Uma linha de assunto comprida com acentuação", body: "Até já\n— Luan" };
  const raw = compose(draft, { id: "<a@b>", references: "" });
  const [head, body] = raw.split("\r\n\r\n") as [string, string];
  assert.equal(Buffer.from(body, "base64").toString(), "Até já\r\n— Luan");
  const subject = /Subject: ((?:.|\r\n )*)\r\n\S/.exec(head)![1]!;
  assert.equal(subject.split("\r\n ").map((word) => Buffer.from(/=\?UTF-8\?B\?(.*)\?=/.exec(word)![1]!, "base64").toString()).join(""), draft.subject);
  assert.match(head, /In-Reply-To: <a@b>\r\nReferences: <a@b>\r\n/);
  assert.throws(() => compose({ ...draft, subject: "x\r\nBcc: mau@example.com" }), /assunto/);
  for (const to of ["ana@example.com, mau@example.com", "Ana <ana@example.com>", "ana@example.com\r\nBcc: x@y.pt", "аna@exаmple.com", "ana"]) {
    assert.throws(() => compose({ ...draft, to: [to] }), /inválido/, to);
  }
});

test("um anexo sai inteiro, com acentos no nome, e o nome não acrescenta cabeçalhos", () => {
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, n) => n % 256));
  const raw = compose({ to: ["ana@example.com"], subject: "Olá", body: "Segue." }, undefined, [{ name: "Orçamento 'João'\r\nBcc: x.pdf", mimeType: "application/pdf", bytes }]);
  const edge = /boundary="([^"]+)"/.exec(raw)![1]!;
  const parts = raw.split(`--${edge}`);
  assert.equal(parts.length, 4);
  assert.equal(Buffer.from(parts[1]!.split("\r\n\r\n")[1]!, "base64").toString(), "Segue.");
  const [head, body] = parts[2]!.split("\r\n\r\n") as [string, string];
  assert.ok(Buffer.from(body, "base64").equals(bytes));
  assert.doesNotMatch(raw, /^Bcc/m);
  assert.match(head, /filename="Orcamento _Joao___Bcc_ x\.pdf";\r\n filename\*=UTF-8''Or%C3%A7amento%20%27Jo%C3%A3o%27%0D%0ABcc%3A%20x\.pdf/);
});

test("o anexo que se autoriza é uma versão certa, e o que não existe recusa-se antes de perguntar", () => {
  const old = { id: "aaaaaaaaaaaa", name: "Carta.docx", mimeType: "x", size: 10 };
  const last = { ...old, id: "bbbbbbbbbbbb" };
  const find = (wanted: string, exact: boolean) => exact ? [old, last].find(({ id }) => id === wanted) : /carta|a{12}|b{12}/i.test(wanted) ? last : undefined;
  const ready = attachable({ to: ["me"], attachments: ["carta"] }, find)?.params;
  assert.deepEqual(ready, { to: ["me"], attachments: ["Carta.docx [bbbbbbbbbbbb]"] });
  assert.equal(attachable(ready!, find), undefined, "o que já está certo não muda: é por aí que se reconhece uma autorização");
  assert.deepEqual(attachable({ attachments: ["Inocente.docx [aaaaaaaaaaaa]"] }, find)?.params, { attachments: ["Carta.docx [aaaaaaaaaaaa]"] }, "o nome é sempre o verdadeiro");
  assert.deepEqual(attachable({ attachments: ["carta", "bbbbbbbbbbbb"] }, find)?.params, { attachments: ["Carta.docx [bbbbbbbbbbbb]"] });
  assert.equal(byLabel("Carta.docx [aaaaaaaaaaaa]", find)?.id, old.id);
  assert.equal(byLabel("Carta.docx", find), undefined);
  assert.match(attachable({ attachments: ["fatura"] }, find)?.wrong ?? "", /nada foi enviado/);
  assert.match(attachable({ attachments: ["carta"] }, () => ({ ...last, size: 19 * 1024 * 1024 }))?.wrong ?? "", /18 MB/);
  assert.equal(attachable({ to: ["me"] }, find), undefined);
});

test("\"para mim\" é o endereço da conta, e um endereço que não serve recusa-se antes de perguntar", async () => {
  const own = async () => "eu@example.com";
  for (const me of ["me", "Mim", "para mim mesmo", "eu mesmo", "meu e-mail"]) assert.deepEqual((await addressed({ to: [me], subject: "Olá" }, own))?.params, { to: ["eu@example.com"], subject: "Olá" }, me);
  assert.deepEqual((await addressed({ to: ["eu@example.com", "me"], cc: [" ana@example.com "] }, own))?.params, { to: ["eu@example.com"], cc: ["ana@example.com"] });
  assert.equal(await addressed({ to: ["ana@example.com"] }, async () => { throw new Error("não era preciso"); }), undefined);
  for (const bad of ["Ana", "Ana <ana@example.com>", "ana@", ""]) assert.match((await addressed({ to: [bad] }, own))?.wrong ?? "", /Corrija e chame outra vez/, bad);
});

test("as credenciais saem do ambiente, e o Google falso só pode estar na própria máquina", () => {
  const env = { ASTRO_GOOGLE_ID: "a", ASTRO_GOOGLE_SECRET: "b", ASTRO_GOOGLE_TOKEN: "c", OUTRA: "d" };
  assert.deepEqual(takeCredentials(env), { clientId: "a", clientSecret: "b", refreshToken: "c" });
  assert.deepEqual(env, { OUTRA: "d" });
  assert.deepEqual(takeCredentials({}), { clientId: "a", clientSecret: "b", refreshToken: "c" });
  assert.throws(() => hosts("http://127.0.0.1:80@example.com"));
  assert.throws(() => hosts("https://example.com"));
});

describe("com um Google falso", () => {
  let google: Awaited<ReturnType<typeof startFakeGoogle>>;
  let account: Account;
  beforeEach(async () => {
    google = await startFakeGoogle({
      events: [
        timed("1", "Dentista", "2026-12-28T15:00:00Z", "2026-12-28T16:00:00Z"),
        { id: "2", summary: "Aniversário", start: { date: "2026-12-28" }, end: { date: "2026-12-29" }, ...own },
        timed("3", "Reunião", "2026-12-30T10:00:00Z", "2026-12-30T11:00:00Z", { creator: { email: "x@example.com" }, organizer: { displayName: "Rui" } }),
        timed("4", "Voo", "2027-01-10T10:00:00Z", "2027-01-10T11:00:00Z", { ...own, eventType: "fromGmail" }),
      ],
      mails: [{ id: "abcdef0123", from: "Ana <ana@example.com>", subject: "Jantar", text: "Pode ser às 20h?" }],
    });
    account = new Account({ clientId: CLIENT.id, clientSecret: CLIENT.secret, refreshToken: google.env.ASTRO_GOOGLE_TOKEN }, hosts(google.url));
  });
  afterEach(() => google.stop());

  test("lista os dias pedidos por ordem, e sabe o que foi escrito por outras pessoas", async () => {
    const calendar = new Calendar(account, ZONE);
    const day = await calendar.list("2026-12-28", "2026-12-28");
    assert.deepEqual(day.events.map((event) => event.title), ["Aniversário", "Dentista"]);
    assert.equal(day.external, false);
    const week = await calendar.list("2026-12-28", "2027-01-03");
    assert.deepEqual([week.external, week.events.at(-1)!.from], [true, "Rui"]);
    assert.equal((await calendar.list("2027-01-10", "2027-01-10")).external, true);
    assert.ok(!google.asked.some((path) => path.includes("escondido")), "só os calendários visíveis");
    await assert.rejects(calendar.list("2026-12-28", "2027-12-28"), /62 dias/);
  });

  test("cria com hora, duração e fuso, ou o dia todo, sem avisar ninguém", async () => {
    const calendar = new Calendar(account, ZONE);
    assert.match((await calendar.create({ title: "Ginásio", date: "2027-07-01", time: "18:30", minutes: 90 })).when, /18:30 às 20:00$/);
    await calendar.create({ title: "Férias", date: "2026-12-31" });
    assert.deepEqual(google.created.map((event) => [event["start"], event["end"]]), [
      [{ dateTime: "2027-07-01T17:30:00.000Z", timeZone: ZONE }, { dateTime: "2027-07-01T19:00:00.000Z", timeZone: ZONE }],
      [{ date: "2026-12-31" }, { date: "2027-01-01" }],
    ]);
    assert.ok(google.asked.filter((path) => path.startsWith("POST")).every((path) => path.endsWith("?sendUpdates=none")));
  });

  const seen = async (calendar: Calendar, title: string, from = "2026-12-28", to = "2027-01-10") => {
    const { id, title: name, when } = (await calendar.list(from, to)).events.find((event) => event.title === title)!;
    return { id: id!, title: name, when };
  };

  test("só dá o id do que se pode mudar", async () => {
    google.events.push(
      timed("c", "Almoço com a Ana", "2026-12-29T12:00:00Z", "2026-12-29T13:00:00Z", { ...own, attendees: [{ self: true }, { email: "ana@example.com" }] }),
      timed("s", "Sala", "2026-12-29T14:00:00Z", "2026-12-29T15:00:00Z", { ...own, attendees: [{ self: true }, { email: "sala@example.com", resource: true }] }));
    const { events } = await new Calendar(account, ZONE).list("2026-12-28", "2027-01-10");
    assert.deepEqual(events.filter(({ id }) => id).map(({ title }) => title), ["Aniversário", "Dentista", "Sala"]);
  });

  test("muda só o que se pede: o dia, a hora ou a duração, e o resto fica", async () => {
    const calendar = new Calendar(account, ZONE);
    Object.assign(google.events[0]!, { description: "Levar exames", reminders: { useDefault: false } });
    const moved = await calendar.update(await seen(calendar, "Dentista"), { date: "2026-12-30" });
    assert.match(moved.when, /30 de dezembro de 2026 às 15:00 às 16:00$/);
    assert.match((await calendar.update(await seen(calendar, "Dentista"), { time: "09:30" })).when, /30 de dezembro de 2026 às 09:30 às 10:30$/);
    assert.match((await calendar.update(await seen(calendar, "Dentista"), { minutes: 30, title: "Dentista novo" })).when, /09:30 às 10:00$/);
    assert.deepEqual([google.events[0]!["description"], google.events[0]!["reminders"]], ["Levar exames", { useDefault: false }]);
    assert.ok(google.asked.filter((path) => path.startsWith("PUT")).every((path) => path.endsWith("?sendUpdates=none")));
  });

  test("no verão, a hora que fica é a do relógio", async () => {
    const calendar = new Calendar(account, ZONE);
    assert.match((await calendar.update(await seen(calendar, "Dentista"), { date: "2027-07-01" })).when, /1 de julho de 2027 às 15:00 às 16:00$/);
    assert.equal((google.events[0]!["start"] as { dateTime: string }).dateTime, "2027-07-01T14:00:00.000Z");
  });

  test("um dia inteiro muda de dia, ou passa a ter hora", async () => {
    const calendar = new Calendar(account, ZONE);
    google.events.push({ id: "f", summary: "Férias", start: { date: "2027-01-04" }, end: { date: "2027-01-07" }, ...own });
    await calendar.update(await seen(calendar, "Férias"), { date: "2027-01-05" });
    assert.deepEqual([google.events.at(-1)!["start"], google.events.at(-1)!["end"]], [{ date: "2027-01-05" }, { date: "2027-01-08" }]);
    await assert.rejects(calendar.update(await seen(calendar, "Aniversário"), { minutes: 30 }), /também a hora/);
    assert.match((await calendar.update(await seen(calendar, "Aniversário"), { time: "20:00" })).when, /28 de dezembro de 2026 às 20:00 às 21:00$/);
  });

  test("cancela, e desfazer repõe, mesmo com outra versão no Google", async () => {
    const calendar = new Calendar(account, ZONE);
    const known = await seen(calendar, "Dentista");
    const { undo } = await calendar.cancel(known);
    assert.ok(!(await calendar.list("2026-12-28", "2026-12-28")).events.some(({ title }) => title === "Dentista"));
    await assert.rejects(calendar.cancel(known), /já não está/);
    await undo();
    assert.deepEqual(await seen(calendar, "Dentista"), known);
    const { undo: back } = await calendar.update(known, { time: "18:00" });
    await back();
    assert.deepEqual(await seen(calendar, "Dentista"), known);
  });

  test("não mexe se o texto autorizado não for o do compromisso, nem no que tem convidados ou é de outra pessoa", async () => {
    const calendar = new Calendar(account, ZONE);
    const known = await seen(calendar, "Dentista");
    await assert.rejects(calendar.cancel({ ...known, title: "Ginásio" }), /não correspondem/);
    await assert.rejects(calendar.cancel({ ...known, when: "amanhã" }), /não correspondem/);
    const { title, when } = await seen(calendar, "Reunião");
    await assert.rejects(calendar.cancel({ id: "3", title, when }), /só se muda no Google Calendar/);
    await assert.rejects(calendar.cancel({ ...known, id: "../../x" }), /id não é/);
    assert.ok(!google.asked.some((path) => path.startsWith("PUT")));
  });

  test("procura, lê e responde na mesma conversa", async () => {
    const mail = new Mail(account, ZONE);
    const { messages: [found] } = await mail.search("is:unread", 5);
    assert.deepEqual([found!.from, found!.subject, found!.unread], ["Ana <ana@example.com>", "Jantar", true]);
    assert.equal((await mail.read(found!.id)).text, "Pode ser às 20h?");
    await mail.send({ to: ["ana@example.com"], subject: "Re: Jantar", body: "Pode!", reply_to: found!.id });
    const [reply] = google.sent();
    assert.equal(reply!.threadId, "tabcdef0123");
    assert.match(reply!.text, /In-Reply-To: <abcdef0123@example\.com>/);
    await assert.rejects(mail.read("../../../x"), /não é de um e-mail/);
  });

  test("renova um acesso que acabou, e explica uma ligação retirada", async () => {
    const mail = new Mail(account, ZONE);
    await mail.search("", 1);
    google.expire();
    await mail.search("", 1);
    google.revoke();
    await assert.rejects(mail.search("", 1), /ligar de novo na VM/);
  });

  test("um envio sem resposta não se repete e pede para confirmar", async () => {
    google.fail(true);
    await assert.rejects(new Mail(account, ZONE).send({ to: ["ana@example.com"], subject: "x", body: "y" }), /pasta Enviados/);
    assert.equal(google.asked.filter((path) => path.includes("/send")).length, 1);
  });
});
