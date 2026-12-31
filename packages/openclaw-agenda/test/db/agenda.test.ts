import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Agenda, type NewEntry } from "../../src/agenda.ts";
import { contextFor, contextForTask } from "../../src/context.ts";
import { createDelivery, type Host } from "../../src/deliver.ts";

const LISBON = "Europe/Lisbon";
/** Hora de Lisboa no inverno, igual a UTC. */
const at = (iso: string) => new Date(`${iso}Z`);
const NOW = at("2026-12-26T17:00");
const entry = (over: Partial<NewEntry> = {}): NewEntry =>
  ({ kind: "reminder", content: "Ligar para a mãe", at: "2026-12-26T18:00", repeat: "once", sessionKey: "agent:main:a", ...over });

describe("agenda", () => {
  let db: TestDatabase;
  let agenda: Agenda;
  before(async () => { db = await createTestDatabase(); agenda = new Agenda(db.pool, LISBON); });
  beforeEach(() => db.pool.query("truncate memory.agenda, memory.briefings cascade"));
  after(() => db?.drop());

  const nextAt = async (id: string) => (await agenda.get(id))?.nextAt?.toISOString().slice(0, 16);
  /** As próximas vezes, avisando em cada uma. */
  async function occurrences(id: string, count: number): Promise<Array<string | undefined>> {
    const times = [];
    for (let i = 0; i < count; i++) {
      const next = (await agenda.get(id))?.nextAt;
      times.push(next?.toISOString().slice(0, 16));
      if (next) await agenda.collect(next);
    }
    return times;
  }

  test("uma data e hora locais", async () => {
    assert.equal(await nextAt((await agenda.create(entry(), NOW)).id), "2026-12-26T18:00");
    // No verão, Lisboa está uma hora à frente de UTC.
    assert.equal(await nextAt((await agenda.create(entry({ at: "2027-07-01T18:00" }), NOW)).id), "2027-07-01T17:00");
  });

  test("os lembretes de um dia incluem os que se repetem e ainda tocam antes", async () => {
    await agenda.create(entry(), NOW);
    await agenda.create(entry({ content: "Remédio", at: "08:00", repeat: "weekly", days: [1, 2, 3, 4, 5, 6, 7] }), NOW);
    await agenda.create(entry({ content: "Resumo", kind: "task", at: "09:00", repeat: "weekly", days: [1, 2, 3, 4, 5, 6, 7] }), NOW);
    assert.deepEqual(await agenda.on("2026-12-26", NOW), [{ content: "Ligar para a mãe", at: "18:00" }], "o remédio de hoje já passou");
    assert.deepEqual(await agenda.on("2026-12-27", NOW), [{ content: "Remédio", at: "08:00" }]);
    assert.deepEqual(await agenda.on("2027-07-01", NOW), [{ content: "Remédio", at: "08:00" }], "em hora de verão");
  });

  test("o que se cancelou volta à mesma hora, se ainda não passou", async () => {
    const once = await agenda.create(entry(), NOW);
    const daily = await agenda.create(entry({ content: "Remédio", at: "08:00", repeat: "weekly", days: [1, 2, 3, 4, 5, 6, 7] }), NOW);
    for (const { id } of [once, daily]) await agenda.cancel(id);
    const later = at("2026-12-29T10:00");
    assert.deepEqual([await agenda.restore(once.id, NOW), await nextAt(once.id)], [true, "2026-12-26T18:00"]);
    assert.deepEqual([await agenda.restore(daily.id, later), await nextAt(daily.id)], [true, "2026-12-30T08:00"]);
    assert.equal(await agenda.restore(once.id, NOW), false, "já está marcado");
    await agenda.cancel(once.id);
    assert.equal(await agenda.restore(once.id, later), false);
    assert.equal(await nextAt(once.id), undefined);
  });

  test("só a hora é a próxima vez que forem essas horas", async () => {
    assert.equal(await nextAt((await agenda.create(entry({ at: "18:00" }), NOW)).id), "2026-12-26T18:00");
    assert.equal(await nextAt((await agenda.create(entry({ at: "08:00" }), NOW)).id), "2026-12-27T08:00");
  });

  test("daqui a tantos minutos", async () => {
    assert.equal(await nextAt((await agenda.create(entry({ at: { inMinutes: 20 } }), NOW)).id), "2026-12-26T17:20");
  });

  test("o que já passou é recusado", async () => {
    await assert.rejects(agenda.create(entry({ at: "2026-12-26T16:00" }), NOW), /já passaram/);
    assert.deepEqual(await agenda.upcoming(), []);
  });

  test("todos os dias às 8h continua às 8h quando a hora muda", async () => {
    const days = [1, 2, 3, 4, 5, 6, 7];
    const { id } = await agenda.create(entry({ at: "2027-03-27T08:00", repeat: "weekly", days }), NOW);
    assert.deepEqual(await occurrences(id, 3), ["2027-03-27T08:00", "2027-03-28T07:00", "2027-03-29T07:00"]);
  });

  test("dias úteis saltam o fim de semana", async () => {
    // 26 de dezembro de 2026 é sábado.
    const { id } = await agenda.create(entry({ at: "09:00", repeat: "weekly", days: [1, 2, 3, 4, 5] }), NOW);
    assert.deepEqual(await occurrences(id, 6), ["28", "29", "30", "31"].map((d) => `2026-12-${d}T09:00`).concat("2027-01-01T09:00", "2027-01-04T09:00"));
  });

  test("por semana sem dias fica no dia da semana da data", async () => {
    const { id } = await agenda.create(entry({ at: "2026-12-29T10:00", repeat: "weekly" }), NOW);
    assert.deepEqual(await occurrences(id, 2), ["2026-12-29T10:00", "2027-01-05T10:00"]);
  });

  test("dia 31 de cada mês e 29 de fevereiro ficam no último dia quando falta", async () => {
    const month = await agenda.create(entry({ at: "2026-12-31T10:00", repeat: "monthly" }), NOW);
    assert.deepEqual(await occurrences(month.id, 4), ["2026-12-31T10:00", "2027-01-31T10:00", "2027-02-28T10:00", "2027-03-31T09:00"]);
    const year = await agenda.create(entry({ at: "2028-02-29T10:00", repeat: "yearly" }), NOW);
    assert.deepEqual(await occurrences(year.id, 2), ["2028-02-29T10:00", "2029-02-28T10:00"]);
  });

  test("depois de dias parado, avisa uma vez e segue em frente", async () => {
    const { id } = await agenda.create(entry({ at: "08:00", repeat: "weekly", days: [1, 2, 3, 4, 5, 6, 7] }), NOW);
    await agenda.collect(at("2026-12-30T12:00"));
    await agenda.collect(at("2026-12-30T12:00"));
    assert.equal((await db.pool.query("select 1 from memory.notices")).rowCount, 1);
    assert.equal(await nextAt(id), "2026-12-31T08:00");
  });

  test("cancelar impede o aviso", async () => {
    const { id } = await agenda.create(entry(), NOW);
    assert.equal(await agenda.cancel(id), true);
    assert.equal(await agenda.cancel(id), false);
    await agenda.collect(at("2026-12-26T19:00"));
    assert.equal(await agenda.take("reminder"), undefined);
  });

  test("há um limite de tarefas ativas", async () => {
    for (let i = 0; i < 20; i++) await agenda.create(entry({ kind: "task" }), NOW);
    await assert.rejects(agenda.create(entry({ kind: "task" }), NOW), /cheia/);
    await agenda.create(entry(), NOW);
  });

  describe("entrega", () => {
    const signal = new AbortController().signal;
    const setup = (over: Partial<Host> = {}, now = at("2026-12-26T18:00")) => {
      const posts: string[] = [];
      const alerts: string[] = [];
      const warnings: string[] = [];
      const host: Host = {
        post: async (notice, body) => { posts.push(body); return notice.sessionKey; },
        work: async () => ({ text: "Está sol.", external: false }),
        alert: async (alert) => { alerts.push(`${alert.title}: ${alert.text}`); },
        warn: (message) => { warnings.push(message); },
        ...over,
      };
      return { posts, alerts, warnings, delivery: createDelivery(agenda, LISBON, host, () => now.getTime()) };
    };
    const settled = async () => (await db.pool.query("select session_key, body, external from memory.notices where settled_at is not null")).rows;

    test("um lembrete é escrito uma só vez", async () => {
      await agenda.create(entry(), NOW);
      await agenda.collect(at("2026-12-26T18:00"));
      const { posts, alerts, delivery } = setup();
      await delivery.reminders(signal);
      await delivery.reminders(signal);
      assert.deepEqual(alerts, ["Lembrete: Ligar para a mãe"]);
      assert.deepEqual(posts, ["⏰ **Lembrete:** Ligar para a mãe"]);
    });

    test("um lembrete atrasado diz para quando era", async () => {
      await agenda.create(entry(), NOW);
      await agenda.collect(at("2026-12-26T21:00"));
      const { posts, delivery } = setup({}, at("2026-12-26T21:00"));
      await delivery.reminders(signal);
      assert.match(posts[0]!, /era para sábado, 26 de dezembro de 2026 às 18:00/);
    });

    test("se a conversa falhar, tenta de novo e no fim guarda para a próxima conversa", async () => {
      await agenda.create(entry(), NOW);
      await agenda.collect(at("2026-12-26T18:00"));
      const { delivery } = setup({ post: async () => { throw new Error("cheio"); } });
      await assert.rejects(delivery.reminders(signal));
      await assert.rejects(delivery.reminders(signal));
      await delivery.reminders(signal);
      assert.equal((await settled())[0].session_key, null);
      assert.equal((await agenda.untold("agent:main:outra", "r", false)).length, 1);
    });

    test("um aviso que não sai não repete o lembrete", async () => {
      await agenda.create(entry(), NOW);
      await agenda.collect(at("2026-12-26T18:00"));
      const { posts, warnings, delivery } = setup({ alert: async () => { throw new Error("sem rede"); } });
      await delivery.reminders(signal);
      await delivery.reminders(signal);
      assert.equal(posts.length, 1);
      assert.match(warnings[0]!, /sem rede/);
    });

    test("uma tarefa entrega o resultado, e se falhar três vezes diz que falhou", async () => {
      await agenda.create(entry({ kind: "task", content: "Como está o tempo?" }), NOW);
      await agenda.collect(at("2026-12-26T18:00"));
      const good = setup({ work: async () => ({ text: "Está sol.", external: true }) });
      await good.delivery.tasks(signal);
      assert.match(good.posts[0]!, /Como está o tempo\?\n\nEstá sol\./);
      assert.equal((await settled())[0].external, true);

      await agenda.create(entry({ kind: "task", content: "Outra", at: "2026-12-26T19:00" }), NOW);
      await agenda.collect(at("2026-12-26T19:00"));
      const bad = setup({ work: async () => { throw new Error("sem modelo"); } });
      await assert.rejects(bad.delivery.tasks(signal));
      await assert.rejects(bad.delivery.tasks(signal));
      assert.deepEqual(bad.posts, []);
      await bad.delivery.tasks(signal);
      assert.match(bad.posts[0]!, /Não consegui fazer esta tarefa/);
    });
  });

  describe("o que o modelo sabe", () => {
    const turn = (runId: string, sessionKey = "agent:main:a") => ({ runId, sessionKey });

    test("a primeira conversa do dia traz o resumo, mesmo que a resposta mude de modelo, e a seguinte não", async () => {
      await agenda.create(entry({ at: "2026-12-27T18:00" }), NOW);
      await agenda.create(entry({ content: "Amanhã", at: "2026-12-28T18:00" }), NOW);
      const morning = at("2026-12-27T08:00");
      // Um teste no terminal, antes dela, não lhe tira o resumo.
      assert.doesNotMatch((await contextFor(agenda, LISBON, turn("r0", "agent:main:explicit:teste"), morning)).text, /primeira conversa|Ligar/);
      const first = await contextFor(agenda, LISBON, turn("r1"), morning);
      assert.match(first.text, /Agora: domingo, 27 de dezembro de 2026 às 08:00/);
      assert.match(first.text, /primeira conversa do dia/);
      assert.match(first.text, /Ligar para a mãe/);
      assert.doesNotMatch(first.text, /Amanhã/);
      assert.equal((await contextFor(agenda, LISBON, turn("r1"), morning)).text, first.text);
      assert.doesNotMatch((await contextFor(agenda, LISBON, turn("r2"), morning)).text, /primeira conversa|Ligar/);
    });

    test("o dia só muda às 4 da manhã", async () => {
      assert.equal(await agenda.firstOfDay("r1", at("2026-12-26T20:00")), true);
      assert.equal(await agenda.firstOfDay("r2", at("2026-12-27T03:59")), false);
      assert.equal(await agenda.firstOfDay("r3", at("2026-12-27T04:00")), true);
    });

    test("um dia sem nada marcado não pede resumo", async () => {
      assert.doesNotMatch((await contextFor(agenda, LISBON, turn("r1"), NOW)).text, /primeira conversa/);
    });

    test("cada aviso é contado uma vez, na conversa onde apareceu", async () => {
      await agenda.firstOfDay("antes", NOW);
      await agenda.create(entry(), NOW);
      await agenda.collect(at("2026-12-26T18:00"));
      const notice = (await agenda.take("reminder"))!;
      await agenda.settle(notice.id, { body: "⏰ Ligar", sessionKey: notice.sessionKey, external: true });
      const later = at("2026-12-26T18:05");
      assert.doesNotMatch((await contextFor(agenda, LISBON, turn("r1", "agent:main:outra"), later)).text, /Ligar/);
      const here = await contextFor(agenda, LISBON, turn("r2"), later);
      assert.match(here.text, /⏰ Ligar/);
      assert.equal(here.external, true);
      assert.doesNotMatch((await contextFor(agenda, LISBON, turn("r3"), later)).text, /Ligar/);
    });
  });

  test("o calendário do dia entra só na primeira conversa, e as tarefas também o recebem", async () => {
    const read = async (date: string) => ({ events: [{ title: `Reunião de ${date}` }] as never, external: true });
    const first = await contextFor(agenda, LISBON, { sessionKey: "a", runId: "1" }, NOW, read);
    assert.match(first.text, /Google Calendar de hoje.*Reunião de 2026-12-26.*primeira conversa do dia/s);
    assert.equal(first.external, true);
    const second = await contextFor(agenda, LISBON, { sessionKey: "a", runId: "2" }, NOW, read);
    assert.deepEqual([second.external, second.text.includes("Reunião")], [false, false]);
    assert.equal((await contextForTask(agenda, LISBON, NOW, read)).external, true);
    const broken = await contextForTask(agenda, LISBON, NOW, async () => { throw new Error("em baixo"); });
    assert.match(broken.text, /não respondeu/);
  });

  test("quem pergunta pelos compromissos recebe hoje e amanhã já lidos", async () => {
    const read = async (date: string) => ({ events: [{ title: `Reunião de ${date}` }] as never, external: date.endsWith("27") });
    await contextFor(agenda, LISBON, { sessionKey: "a", runId: "1" }, NOW, read);
    const asked = await contextFor(agenda, LISBON, { sessionKey: "a", runId: "2", asks: true }, NOW, read);
    assert.match(asked.text, /hoje e de amanhã, já lido.*2026-12-26.*2026-12-27/s);
    assert.equal(asked.external, true);
    const broken = await contextFor(agenda, LISBON, { sessionKey: "a", runId: "2", asks: true }, NOW, async () => { throw new Error("em baixo"); });
    assert.doesNotMatch(broken.text, /já lido/, "o modelo ainda o pode pedir");
  });

  test("as tarefas do dia entram só na primeira conversa, e sem elas o resumo continua", async () => {
    const none = async () => undefined;
    const due = async (date: string) => ({ tasks: [{ title: "Pagar a luz", due: date }], more: 0 });
    const first = await contextFor(agenda, LISBON, { sessionKey: "a", runId: "1" }, NOW, none, due);
    assert.match(first.text, /Tarefas para hoje.*Pagar a luz.*2026-12-26.*primeira conversa do dia/s);
    assert.equal(first.external, false);
    assert.doesNotMatch((await contextFor(agenda, LISBON, { sessionKey: "a", runId: "2" }, NOW, none, due)).text, /Pagar/);
    assert.match((await contextForTask(agenda, LISBON, NOW, none, due)).text, /Pagar a luz/);
    assert.match((await contextForTask(agenda, LISBON, NOW, none, async () => { throw new Error("em baixo"); })).text, /Agenda de hoje.*lista de tarefas não respondeu/s);
  });
});
