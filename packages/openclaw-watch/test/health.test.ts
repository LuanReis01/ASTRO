import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { asksReport, mayAskHealth, newsIn, problemsIn, readChecked, report, reportedBefore, statusOf, ToldFile, type Checked, type Told } from "../src/health.ts";

const MIN = 60_000;
const NOW = Date.parse("2026-12-28T12:00:00Z");
const ago = (minutes: number) => NOW / 1000 - minutes * 60;
const checked = (over: Partial<Checked> = {}): Checked => ({ at: ago(1), home: true, disk: 41, memory: 62, backup: ago(9 * 60), problems: {}, ...over });

describe("o relatório", () => {
  test("com tudo bem", () => assert.equal(report(checked(), { resting: () => [], pc: () => true }, NOW),
    "Todos os sistemas funcionando. A memória, a voz e a casa respondem normalmente. No servidor, disco em 41% e RAM em 62%. Última cópia de segurança há 9 horas. O PC está ligado."));
  test("sem casa, sem PC e sem cópias, não fala do que não existe", () => assert.equal(report(checked({ home: false, backup: null }), {}, NOW),
    "Todos os sistemas funcionando. A memória e a voz respondem normalmente. No servidor, disco em 41% e RAM em 62%."));
  test("diz o que avariou e há quanto tempo, sem o dar também como bom", () => {
    const text = report(checked({ problems: { voz: ago(12), memoria: ago(180) } }), { googleRefusedSince: () => NOW - 3 * 24 * 60 * MIN }, NOW);
    assert.match(text, /^Há 3 problemas\. O Google .*\(há 3 dias\)\. A memória não responde.*\(há 3 horas\)\. A voz não responde.*\(há 12 minutos\)\. A casa responde normalmente\./);
  });
  test("os modelos que recusaram aparecem pelo nome", () => {
    const text = report(checked(), { resting: () => ["workers-ai/@cf/google/gemma-x", "openai/gpt-x"] }, NOW);
    assert.match(text, /Gemma e ChatGPT recusaram pedidos há pouco/);
  });
  test("diz quantas perguntas passaram para o Pro, e quando já não passam mais", () => {
    const said = (used: number) => report(checked(), { extra: () => ({ used, limit: 30 }) }, NOW);
    assert.doesNotMatch(said(0), /Claude Pro/);
    assert.match(said(4), /Hoje passei 4 de 30 perguntas mais exigentes para o Claude Pro\./);
    assert.match(said(30), /Já passei hoje as 30 .*respondem os modelos gratuitos\./);
  });
  test("diz quanto do Pro está usado, e porque é que o segundo plano espera", () => {
    const plan = { at: NOW - 12 * MIN, hours: { used: 80, resetsAt: NOW + 130 * MIN }, week: { used: 52, resetsAt: NOW + 5 * 24 * 60 * MIN }, today: { runs: 7 } };
    const said = (over: object) => report(checked(), { plan: () => ({ ...plan, ...over }) }, NOW);
    assert.match(said({}), /Do Claude Pro estão usados 80% das 5 horas e 52% da semana, contando o que você faz fora daqui \(visto há 12 minutos\)\./);
    assert.doesNotMatch(said({}), /pausa/);
    assert.match(said({ pause: { reason: "hours", until: NOW + 130 * MIN } }), /em pausa para sobrar Claude Pro para você, e continua daqui a 2 horas\./);
    assert.match(said({ pause: { reason: "paying" } }), /créditos pagos/);
    assert.equal(report(checked(), { plan: () => ({ today: { runs: 0 } }) }, NOW), report(checked(), {}, NOW));
    assert.deepEqual(statusOf(checked(), { plan: () => ({ ...plan, pause: { reason: "day" } }) }, NOW).plan,
      { at: plan.at, hours: plan.hours, week: plan.week, runs: 7, paused: "O trabalho em segundo plano já gastou o máximo de hoje e continua amanhã." });
  });
  test("sem verificação recente, não garante o resto", () => {
    for (const old of [undefined, checked({ at: ago(11) })]) {
      const text = report(old, {}, NOW);
      assert.match(text, /^Há um problema\. A verificação da VM parou/);
      assert.doesNotMatch(text, /normalmente|disco/);
    }
  });
  test("ignora os problemas do Gateway, que já passaram se o ASTRO responde", () =>
    assert.deepEqual(problemsIn(checked({ problems: { gateway: ago(9), travao: ago(9), pausa: ago(9) } }), {}, NOW), []));
});

describe("o estado em partes, para a página", () => {
  test("diz o que avariou, com o arranjo, e o que está bem", () => {
    const { problems, server, extra, pc } = statusOf(checked({ problems: { voz: ago(12), "copia-velha": ago(60), gateway: ago(1) } }), { pc: () => false }, NOW);
    assert.deepEqual(problems.map(({ fix }) => fix), ["Na VM: sudo astro copia criar", null]);
    assert.equal(problems[1]!.since, NOW - 12 * MIN);
    assert.deepEqual(server?.systems, [{ name: "Memória", ok: true }, { name: "Voz", ok: false }, { name: "Casa", ok: true }]);
    assert.deepEqual([server?.disk, server?.backup, extra, pc], [41, NOW - 9 * 60 * MIN, null, false]);
  });
  test("sem verificação recente, não garante nada do servidor", () =>
    assert.equal(statusOf(checked({ at: ago(11) }), {}, NOW).server, null));
});

test("reconhece o pedido, e só ele", () => {
  for (const yes of ["Relatório de sistemas", "ASTRO, relatório de sistemas.", "Astro, me dá o relatório dos sistemas, por favor", "Status", "status do sistema",
    "Faz um diagnóstico", "Faça um diagnóstico completo", "Como estão os sistemas?", "Como estão os seus sistemas?", "Está tudo funcionando?", "Tudo funcionando com você?", "Todos os sistemas operacionais?"])
    assert.ok(asksReport(yes), yes);
  for (const no of ["Diagnóstico do PC", "Qual o status do meu pedido?", "Como você está?", "Sistemas", "Como está o tempo?", "Faz um relatório de vendas", "Me explica o que é um diagnóstico",
    "Está tudo funcionando na impressora?", "sistema", "Relatório", "Faz", "/status"])
    assert.equal(asksReport(no), false, no);
});

test("o relatório acompanha perguntas sobre avarias, e não o resto", () => {
  for (const yes of ["Por que a voz não está funcionando?", "O que falhou?", "Que aviso foi esse?", "Tem cópia de segurança?"]) assert.ok(mayAskHealth(yes), yes);
  for (const no of ["Conta uma piada", "Acende a luz", "Que horas são?"]) assert.equal(mayAskHealth(no), false, no);
});

test("sabe que a última pergunta já teve o relatório", () => {
  assert.ok(reportedBefore([{ role: "user", content: [{ type: "text", text: "Agora: segunda\nRelatório de sistemas" }] }]));
  assert.equal(reportedBefore([{ role: "user", content: "Relatório de sistemas" }, { role: "assistant", content: "x" }]), false);
  assert.equal(reportedBefore([]), false);
});

describe("os avisos", () => {
  const voice = (minutes: number, now = NOW) => [{ name: "voz", since: now - minutes * MIN }];

  test("só depois de 5 minutos, e uma vez", () => {
    assert.equal(newsIn(voice(4), {}, true, NOW).news, undefined);
    const first = newsIn(voice(5), {}, true, NOW);
    assert.equal(first.news?.spoken, "A voz não responde, por isso só funciono por texto.");
    assert.equal(newsIn(voice(6), first.told, true, NOW + MIN).news, undefined);
  });
  test("conta quando volta, ao fim de 5 minutos bem", () => {
    let { told } = newsIn(voice(5), {}, true, NOW);
    ({ told } = newsIn([], told, true, NOW + MIN));
    assert.equal(newsIn([], told, true, NOW + 5 * MIN).news, undefined);
    const back = newsIn([], told, true, NOW + 6 * MIN);
    assert.equal(back.news?.text, "A voz voltou.");
    assert.equal(newsIn([], back.told, true, NOW + 7 * MIN).news, undefined);
  });
  test("a ir e vir, não repete durante 6 horas", () => {
    let told: Told = {};
    let spoken = 0;
    for (let minute = 0; minute < 350; minute++) {
      const now = NOW + minute * MIN;
      const result = newsIn(minute % 20 < 10 ? voice(minute % 20, now) : [], told, true, now);
      told = result.told;
      if (result.news) spoken++;
    }
    assert.equal(spoken, 2);
    assert.ok(newsIn(voice(5, NOW + 400 * MIN), told, true, NOW + 400 * MIN).news);
  });
  test("de noite espera pela manhã, e o que se resolveu entretanto não se conta", () => {
    const night = newsIn(voice(30), {}, false, NOW);
    assert.equal(night.news, undefined);
    assert.ok(newsIn(voice(400), night.told, true, NOW).news);
    assert.equal(newsIn([], night.told, true, NOW).news, undefined);
  });
  test("o comando vai escrito, e não se diz", () => {
    const { news } = newsIn([{ name: "google", since: NOW - 10 * MIN }], {}, true, NOW);
    assert.match(news!.text, /sudo astro google/);
    assert.doesNotMatch(news!.spoken, /sudo/);
  });
  test("sem a verificação da VM, não diz que os outros problemas passaram", () => {
    const { told } = newsIn(voice(5), {}, true, NOW);
    const blind = [{ name: "monitor", since: NOW - 60 * MIN }];
    const later = newsIn(blind, told, true, NOW + MIN);
    const still = newsIn(blind, later.told, true, NOW + 60 * MIN);
    assert.equal(still.news, undefined);
    assert.equal(still.told["voz"]!.open, true);
  });
});

test("um aviso já dado não se repete, mesmo sem se conseguir guardar", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-estado-"));
  try {
    // Uma pasta que não se pode criar.
    const told = new ToldFile(join(dir, "ficheiro", "avarias.json"));
    const before = told.read();
    writeFileSync(join(dir, "ficheiro"), "");
    const problems = [{ name: "voz", since: 0 }];
    const now = 3_600_000;
    const first = newsIn(problems, before, true, now);
    assert.ok(first.news);
    assert.throws(() => told.write(first.told), { code: "EEXIST" });
    assert.equal(newsIn(problems, told.read(), true, now + 60_000).news, undefined);
  } finally { rmSync(dir, { recursive: true }); }
});

test("os ficheiros: em falta ou estragados não derrubam nada", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-estado-"));
  try {
    const file = join(dir, "a", "avarias.json");
    assert.equal(readChecked(file), undefined);
    assert.deepEqual(new ToldFile(file).read(), {});
    new ToldFile(file).write({ voz: { at: 1, open: true } });
    assert.deepEqual(new ToldFile(file).read(), { voz: { at: 1, open: true } });
    writeFileSync(file, "{");
    assert.deepEqual(new ToldFile(file).read(), {});
    assert.equal(readChecked(file), undefined);
  } finally { rmSync(dir, { recursive: true }); }
});
