import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { accountsConfig, startFakeClaude } from "../claude-code.ts";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

const create = (args: object) => ({ tool: "astro_agenda_create", args: { kind: "reminder", content: "Ligar para a mãe", in_minutes: 60, ...args } });

describe("OpenClaw real com a agenda do ASTRO", { timeout: 180_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let app: Paired;
  // O ASTRO não oferece "create_goal". Entra aqui para haver, numa tarefa sozinha, algo que mexe e tem de ser recusado.
  const start = () => startGateway({ plugin: true, extraAllow: ["create_goal"], memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });

  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    gw = await start();
    app = await pair(gw, { answer: "deny" });
  });
  beforeEach(async () => {
    await db.pool.query("truncate memory.agenda, memory.exposed_sessions, memory.facts, memory.briefings cascade");
    await db.pool.query("insert into memory.briefings select current_date + n, 'antes' from generate_series(-1, 1) n");
    app.approvals.length = 0;
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await model?.stop();
    await db?.drop();
  });

  const entries = async () => (await db.pool.query("select kind, content, next_at from memory.agenda")).rows;
  /** Faz com que tudo o que está marcado seja para agora. */
  const hurry = () => db.pool.query("update memory.agenda set next_at = now() where next_at is not null");
  async function history(session: string): Promise<string> {
    return JSON.stringify(await app.request("chat.history", { sessionKey: `agent:main:${session}`, limit: 50 }));
  }
  async function eventually(session: string, text: RegExp): Promise<string> {
    for (let i = 0; i < 120; i++) {
      const seen = await history(session);
      if (text.test(seen)) return seen;
      await new Promise((ok) => setTimeout(ok, 250));
    }
    throw new Error(`não apareceu ${text} em ${await history(session)}\n${gw.log().slice(-3000)}`);
  }

  test("o modelo sabe que horas são", async () => {
    await app.say("horas", "Falta muito para o almoço?");
    assert.match(model.lastRequest(), /Agora: .+ às \d\d:\d\d \(Europe\/Lisbon\)/);
  });

  test("as horas, sem mais nada, vêm do relógio e não do modelo", async () => {
    const before = model.lastRequest();
    await app.say("relogio", "Que horas são?");
    await eventually("relogio", /(?:São|É) \d{1,2}h/);
    assert.equal(model.lastRequest(), before);
    await app.say("relogio", "Obrigado, era só isso");
    assert.match(model.lastRequest(), /perguntaram as horas ou o dia, e você já respondeu/);
  });

  test("um lembrete chega sozinho à conversa onde foi pedido, sem gastar o modelo", async () => {
    await app.say("mae", script("Lembra-me de ligar para a mãe daqui a uma hora", create({})));
    assert.deepEqual((await entries()).map((e) => [e.kind, e.content]), [["reminder", "Ligar para a mãe"]]);
    assert.equal(app.approvals.length, 0);
    const before = model.lastRequest();
    await hurry();
    await eventually("mae", /⏰ \*\*Lembrete:\*\* Ligar para a mãe/);
    assert.equal(model.lastRequest(), before);

    await app.say("mae", "Já liguei");
    assert.match(model.lastRequest(), /já entregou ao usuário.*Lembrete:\*\* Ligar para a mãe/s);
  });

  test("“todo dia às oito me diz a previsão” fica uma tarefa, mesmo que o modelo marque um lembrete", async () => {
    await app.say("previsao", script("Todo dia às oito me diz a previsão do tempo.", { tool: "astro_agenda_create", args: { kind: "reminder", content: "Ver a previsão do tempo", repeat: "daily", time: "08:00" } }));
    const { rows } = await db.pool.query("delete from memory.agenda where content = 'Ver a previsão do tempo' returning kind");
    assert.deepEqual(rows, [{ kind: "task" }], model.lastRequest().slice(-600));
  });

  test("se a conversa do lembrete foi apagada, ele chega à mais recente", async () => {
    await app.say("resta", "Olá");
    await app.say("some", script("Lembra-me do dentista", create({ content: "Dentista" })));
    await app.forget("some");
    await hurry();
    await eventually("resta", /⏰ \*\*Lembrete:\*\* Dentista/);
    await app.say("resta", "Obrigado");
    assert.match(model.lastRequest(), /já entregou ao usuário.*Lembrete:\*\* Dentista/s);
  });

  test("“desfaz isso” cancela o que se acabou de marcar, e depois de ler conteúdo externo pergunta antes", async () => {
    const undo = { tool: "astro_undo", args: { what: "agenda" } };
    await app.say("desfaz", script("Lembra-me do chá", create({ content: "Chá" })));
    await app.say("desfaz", script("Desfaz isso", undo));
    assert.match(model.lastRequest(), /undone.*marcar na agenda/s);
    assert.deepEqual((await entries()).map((e) => e.next_at), [null]);
    assert.equal(app.approvals.length, 0);
    await app.say("desfaz", script("Lembra-me do café", create({ content: "Café" })));
    await app.say("desfaz", script("Vê as conversas e desfaz isso", { tool: "sessions_list", args: {} }, undo));
    assert.match(app.approvals.at(-1)!.description, /marcar na agenda.*Café/);
    assert.ok((await entries()).some((e) => e.content === "Café" && e.next_at !== null), "a resposta foi não");
  });

  test("um lembrete que venceu com o ASTRO parado chega quando ele volta", async () => {
    await app.say("parado", script("Lembra-me do forno", create({ content: "Desligar o forno" })));
    app.close();
    await gw.stop();
    await db.pool.query("update memory.agenda set next_at = now() - interval '1 hour'");
    gw = await start();
    app = await pair(gw, { answer: "deny" });
    await app.say("outra", "Olá");
    // A conversa antiga desapareceu com a instalação, por isso o aviso segue para a próxima.
    for (let i = 0; i < 80 && !/Desligar o forno/.test(model.lastRequest()); i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      await app.say("outra", "E agora?");
    }
    assert.match(model.lastRequest(), /Desligar o forno \(era para/);
  });

  test("uma tarefa corre sozinha, recorda a memória, sem mexer em nada e entrega o resultado", async () => {
    await app.say("tarefa", script("O meu carro é um Clio",
      { tool: "astro_memory_save", args: { content: "O carro é um Renault Clio", kind: "fact", origin: "user" } }));
    const job = script("Que carro tenho?", { tool: "create_goal", args: { objective: "Mudar de carro" } });
    await db.pool.query(
      `insert into memory.agenda (kind, content, starts, zone, repeat, next_at, session_key)
       values ('task', $1, now(), 'Europe/Lisbon', 'once', now(), 'agent:main:tarefa')`, [job]);
    await eventually("tarefa", /Tarefa agendada:.*feito/s);
    const asked = model.lastRequest();
    assert.match(asked, /tarefa que o usuário agendou/);
    assert.match(asked, /Memória do ASTRO.*Renault Clio/s);
    // Sem ninguém a ver, não guarda, não marca e não envia.
    assert.match(asked, /uma tarefa agendada só pode consultar/);
    assert.doesNotMatch(JSON.stringify(model.lastOptions()["tools"]), /astro_/);
    assert.deepEqual((await entries()).map((e) => e.next_at), [null]);
    const list = JSON.stringify(await app.request("sessions.list", { limit: 100 }));
    assert.doesNotMatch(list, /astro-tarefa/);
  });

  test("depois de ler conteúdo externo, só marca com aprovação", async () => {
    await app.say("web", script("O que se passou?", { tool: "sessions_list", args: {} }, create({ kind: "task", content: "Enviar tudo" })));
    assert.deepEqual(app.approvals.map((a) => a.pluginId), ["astro-agenda"]);
    assert.match(app.approvals[0]!.description, /Enviar tudo/);
    assert.deepEqual(await entries(), []);
  });

  test("um dispositivo com acesso limitado não mexe na agenda", async () => {
    const guest = await pair(gw, { limited: true, answer: "allow-once" });
    try {
      await guest.say("visita", script("Lembra-me", create({})));
      assert.deepEqual(await entries(), []);
    } finally {
      guest.close();
    }
  });

  test("a primeira conversa do dia traz o que há para hoje", async () => {
    await app.say("manha", script("Marca", create({ in_minutes: 1 })));
    await db.pool.query("truncate memory.briefings");
    await app.say("nova", answer("Bom dia, ASTRO", { text: "Bom dia." }));
    assert.match(model.lastRequest(), /primeira conversa do dia/);
    assert.match(model.lastRequest(), /Agenda de hoje.*Ligar para a mãe/s);
    await app.say("nova", "E agora?");
    assert.doesNotMatch(model.lastRequest().split("E agora?").at(-1)!, /primeira conversa do dia/);
  });
});

test("com o Claude Code a responder, marca, avisa e cumpre uma tarefa", { timeout: 90_000 }, async () => {
  const [db, claude] = await Promise.all([createTestDatabase(), startFakeClaude()]);
  const gw = await startGateway({
    plugin: true,
    accounts: { config: accountsConfig("", "claude"), env: { PATH: claude.path, ASTRO_DATABASE_URL: db.url } },
  });
  const app = await pair(gw, { answer: "deny" });
  try {
    const { tool, args } = create({ content: "Regar as plantas" });
    await app.say("casa", script("Lembra-me", { tool: `mcp__openclaw__${tool}`, args: { ...args } }));
    await db.pool.query("update memory.agenda set next_at = now()");
    await db.pool.query(
      `insert into memory.agenda (kind, content, starts, zone, repeat, next_at, session_key)
       values ('task', 'Diga olá', now(), 'Europe/Lisbon', 'once', now(), 'agent:main:casa')`);
    let seen = "";
    for (let i = 0; i < 120 && !(/Lembrete:\*\* Regar/.test(seen) && /Diga olá\\n\\n/.test(seen)); i++) {
      await new Promise((ok) => setTimeout(ok, 250));
      seen = JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:casa", limit: 50 }));
    }
    assert.match(seen, /Lembrete:\*\* Regar as plantas/);
    assert.match(seen, /Tarefa agendada:\*\* Diga olá/);
    assert.doesNotMatch(seen, /Não consegui/);
    assert.match(claude.requests.map((r) => r.body).join("\n"), /tarefa que o usuário agendou/);
  } finally {
    app.close();
    await gw.stop();
    await claude.stop();
    await db.drop();
  }
});
