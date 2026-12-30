import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { accountsConfig, startFakeClaude } from "./claude-code.ts";
import { answer, script, startFakeModel } from "./fake-model.ts";
import { startGateway, type Gateway } from "./gateway.ts";
import { pair, type Paired } from "./paired.ts";

type FakeClaude = Awaited<ReturnType<typeof startFakeClaude>>;
type FakeModel = Awaited<ReturnType<typeof startFakeModel>>;

const tool = (name: string, args: Record<string, unknown> = {}) => ({ tool: name, args });

describe("modelos de IA, com o OpenClaw e o Claude Code reais", () => {
  let claude: FakeClaude;
  let free: FakeModel;
  let gw: Gateway;
  let app: Paired;

  before(async () => {
    [claude, free] = await Promise.all([startFakeClaude(), startFakeModel()]);
    // O ChatGPT está na lista mas sem conta: tal como se a OpenAI recusasse a conta gratuita.
    const config = accountsConfig(free.baseUrl, "claude", "chatgpt", "cloudflare");
    // Abre uma ferramenta na configuração para provar que a política a trava sozinha.
    gw = await startGateway({
      plugin: true, extraAllow: ["agents_list"],
      accounts: { config, env: { PATH: claude.path, CLOUDFLARE_API_TOKEN: "x" } },
    });
    app = await pair(gw);
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await Promise.all([claude?.stop(), free?.stop()]);
  });

  test("depois de arrancar prepara-se sozinho, sem gastar nenhum modelo", async () => {
    for (let i = 0; i < 60 && !gw.log().includes("aquecido em"); i++) await new Promise((ok) => setTimeout(ok, 500));
    assert.match(gw.log(), /astro-models: aquecido em \d+ ms/);
    assert.equal(free.requestsWith("Aquecer.").length, 0);
    assert.ok(claude.requests.every(({ body }) => !body.includes("Aquecer.")));
  });

  test("o dia a dia responde com o modelo gratuito e não gasta o Pro", async () => {
    await app.say("dia", answer("O gato chama-se Faísca", { text: "Que nome luminoso!" }));
    assert.match(free.lastRequest(), /O gato chama-se Faísca/);
    assert.equal(claude.requests.length, 0);
    const { chat_template_kwargs, max_tokens, max_completion_tokens, headers } = free.lastOptions() as any;
    // A pensar antes, a voz ficava segundos em silêncio.
    assert.deepEqual(chat_template_kwargs, { enable_thinking: false });
    assert.equal(max_completion_tokens ?? max_tokens, 4096);
    assert.equal(headers["x-session-affinity"], "astro");
    // As horas vão na mensagem. Com esta ferramenta, o modelo fazia uma segunda volta para as dizer.
    assert.ok(!free.lastTools().includes("session_status"), free.lastTools().join(", "));
    // A página não mostra as perguntas desta: o ASTRO pergunta por escrito, na resposta.
    assert.ok(!free.lastTools().includes("ask_user"), free.lastTools().join(", "));
  });

  test("quando o modelo gratuito só promete, faz-se cumprir, e a promessa não chega à pessoa", async () => {
    await app.say("promessa", answer("Me fala das baleias", { text: "Vou pesquisar as informações mais recentes sobre as baleias." }));
    assert.match(gw.log(), /prometeu e não fez, pediu-se outra vez/);
    const seen = JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:promessa", limit: 10 }));
    assert.match(seen, /feito/);
    assert.doesNotMatch(seen, /Vou pesquisar/);
  });

  test("uma resposta que pára em \"vou procurar\" continua, e uma chamada escrita como texto não aparece", async () => {
    const long = "As baleias são mamíferos, respiram ar e vivem em todos os oceanos, das águas quentes às geladas. ".repeat(3);
    const said = async (session: string, question: string, text: string) => {
      await app.say(session, answer(question, { text }));
      const { messages } = await app.request("chat.history", { sessionKey: `agent:main:${session}`, limit: 10 }) as { messages: Array<{ role: string }> };
      return JSON.stringify(messages.filter(({ role }) => role === "assistant"));
    };
    const went = await said("parou", "Me conta das baleias", `${long}Vou procurar agora mais fotos.`);
    assert.match(went, /Vou procurar agora mais fotos\..*feito/s);
    const typed = await said("escrita", "Me explica as baleias", `${long}[tool call id=call_1 name=astro_home_sync] {"link":"smartlife"}`);
    assert.match(typed, /As baleias são.*feito/s);
    assert.doesNotMatch(typed, /tool call|smartlife/);
  });

  test("duas chamadas à mesma ferramenta, que a Cloudflare manda com o mesmo número, fazem-se as duas", async () => {
    const asked = script("Abre dois grupos", { ...tool("astro_tools_open", { groups: ["casa"] }), again: { groups: ["noticias"] } });
    await app.say("duas", asked);
    const results = (JSON.parse(free.lastBody()) as Array<{ role: string }>).filter((m) => m.role === "tool");
    assert.equal(results.length, 2, free.lastBody().slice(-1_500));
    assert.equal(new Set(results.map((m) => (m as any).tool_call_id)).size, 2);
    assert.equal(claude.requests.some(({ body }) => body.includes("Abre dois grupos")), false);
  });

  test("com três ferramentas falhadas de seguida, pára de insistir e responde", async () => {
    // Sem base de dados neste Gateway, a memória falha sempre.
    const failing = () => tool("astro_memory_search", { query: "notícias" });
    await app.say("insiste", script("Insiste muito", ...Array.from({ length: 6 }, failing)));
    assert.match(gw.log(), /falharam de seguida, respondeu-se com o que havia/);
    const asked = free.requestsWith("Insiste muito");
    assert.ok(asked.some(({ body, tools }) => body.includes("As ferramentas falharam várias vezes") && tools.length === 0));
    assert.equal("tools" in free.lastOptions(), false);
  });

  test("se um lembrete falhou, a pessoa ouve que não ficou feito, mesmo que o modelo diga que sim", async () => {
    await app.say("mentira", script("Lembra-me do chá", tool("astro_agenda_create", { kind: "reminder", content: "Chá", in_minutes: 5 })));
    const seen = JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:mentira", limit: 10 }));
    assert.match(free.lastRequest(), /NÃO ficou feito: astro_agenda_create/);
    assert.match(seen, /Isso não ficou feito/);
    assert.doesNotMatch(seen, /"text":"feito"/);
  });

  test("as marcas internas do modelo não chegam à pessoa", async () => {
    await app.say("marcas", answer("Fala das estrelas", { text: "<|channel>thought pensei <channel|>As estrelas são sóis." }));
    const seen = JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:marcas", limit: 10 }));
    assert.match(seen, /As estrelas são sóis/);
    assert.doesNotMatch(seen, /channel|pensei/);
  });

  test("a auditoria não tem nada crítico, e o modelo pequeno não abre páginas", async () => {
    const out = await gw.cli("security", "audit", "--json");
    const report = JSON.parse(out.slice(out.indexOf("{"))) as { summary: { critical: number }; suppressedFindings: Array<{ finding?: { detail: string }; detail?: string }> };
    assert.equal(report.summary.critical, 0, out);
    assert.match(JSON.stringify(report.suppressedFindings), /gemma-4.*web=\[web_search\]/);
  });

  test("o modelo gratuito recebe um pedido pequeno e abre as ferramentas de que precisa", async () => {
    await app.say("leve", answer("Olá, ASTRO", { text: "Olá!" }));
    assert.ok(!free.lastTools().includes("sessions_search"), free.lastTools().join(", "));
    const size = free.lastBody().length + JSON.stringify(free.lastOptions()["tools"]).length;
    // Eram uns 50 000 caracteres, e a quota da Cloudflare só dava para umas 20 mensagens por dia.
    assert.ok(size < 17_000, `o pedido tem ${size} caracteres`);
    assert.match(free.lastRequest(), /## Autorização.*## Conteúdo de fora/s);

    await app.say("leve", script("E a Joana?", tool("astro_tools_open", { groups: ["conversas"] }), tool("sessions_search", { query: "Joana" })));
    assert.ok(free.lastTools().includes("sessions_search"), free.lastTools().join(", "));
    const audit = readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8");
    assert.match(audit, /"tool":"astro_tools_open","level":1,"outcome":"allow"/);
    assert.match(audit, /"tool":"sessions_search","level":1,"outcome":"allow"/);
  });

  test("um pedido difícil passa sozinho para o Sonnet, que conhece a conversa", async () => {
    await app.say("dia", "Cria uma planilha com as despesas dele");
    assert.equal(claude.requests.length, 1);
    assert.equal(claude.requests[0]?.model, "claude-sonnet-5-6");
    // Ao Claude vão todas as ferramentas, por isso não precisa da que as abre.
    assert.ok(claude.requests[0].tools.includes("mcp__openclaw__sessions_search"), claude.requests[0].tools.join(", "));
    assert.ok(!claude.requests[0].tools.includes("mcp__openclaw__astro_tools_open"));
    assert.match(claude.requests[0].body, /Usuário: O gato chama-se Faísca.*ASTRO: Que nome luminoso!/);
  });

  test("a meio, um pedido simples volta ao gratuito e o trabalho continua no Pro", async () => {
    await app.say("dia", answer("Que horas é a consulta?", { text: "São treze e vinte" }));
    assert.equal(claude.requests.length, 1);
    assert.match(free.lastRequest(), /feito pelo Claude/);
    await app.say("dia", answer("Quais são as notícias de hoje?", { text: "Choveu no norte." }));
    assert.equal(claude.requests.length, 1);
    await app.say("dia", "Agora muda a coluna B");
    assert.equal(claude.requests.length, 2);
    assert.match(claude.requests[1]!.body, /São treze e vinte/);
  });

  test("pelo Claude Code, a política decide todas as ferramentas e as dele não existem", async () => {
    const trap = join(tmpdir(), `astro-armadilha-${process.pid}`);
    await app.say("regras", script("Usa o Pro",
      tool("mcp__openclaw__agents_list"),
      tool("Bash", { command: `touch ${trap}`, description: "x" }),
      tool("Write", { file_path: trap, content: "x" }),
      tool("Read", { file_path: "/etc/passwd" }),
      tool("WebSearch", { query: "x" }),
      tool("WebFetch", { url: "https://example.com", prompt: "x" }),
    ));
    const { body, tools } = claude.requests.at(-1)!;
    assert.deepEqual(tools.filter((name) => !name.startsWith("mcp__openclaw__")), []);
    const results = (JSON.parse(body).messages as Array<{ content: unknown }>).flatMap((m) => Array.isArray(m.content) ? m.content : [])
      .filter((b) => b.type === "tool_result") as Array<{ content: string; is_error?: boolean }>;
    assert.equal(results.length, 6);
    assert.ok(results.every((r) => r.is_error), JSON.stringify(results));
    assert.match(results[0]!.content, /ASTRO: Ferramenta ou ação não classificada/);
    assert.ok(!existsSync(trap));
    assert.match(readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8"), /"tool":"agents_list","level":null,"outcome":"deny"/);
  });

  const MATHS = "Comprei três camisas a 24,90 e um casaco a 79 euros. Quanto paguei?";
  test("uma conta com vários passos passa para o Sonnet, e a pergunta seguinte volta ao gratuito", async () => {
    const before = claude.requests.length;
    await app.say("contas", MATHS);
    assert.deepEqual(claude.requests.slice(before).map((r) => r.model), ["claude-sonnet-5-6"]);
    assert.match(gw.log(), /foi para o Pro \(1 de 30 hoje\)/);
    await app.say("contas", answer("E onde fica a loja?", { text: "No centro." }));
    assert.equal(claude.requests.length, before + 1);
  });

  test("quando a pessoa diz que está errado, o Sonnet responde e vê a resposta que falhou", async () => {
    await app.say("emenda", answer("Qual é o rio de Amarante?", { text: "É o Mondego." }));
    await app.say("emenda", "Isso está errado.");
    const { model, body } = claude.requests.at(-1)!;
    assert.equal(model, "claude-sonnet-5-6");
    assert.match(body, /É o Mondego/);
  });

  test("com o Pro esgotado, avisa em vez de responder com um modelo mais fraco", async () => {
    claude.exhaust("You've hit your session limit · resets 3pm (UTC)");
    await app.say("dia", "E a coluna C");
    const row = await app.request("chat.history", { sessionKey: "agent:main:dia", limit: 1 });
    assert.match(JSON.stringify(row), /hit your session limit/);
    await app.say("dia", "Usa o gratuito");
    assert.match(free.lastRequest(), /Usa o gratuito/);
    claude.exhaust(undefined);
  });

  test("o Claude conhece a conversa mesmo quando o OpenClaw lhe abre uma sessão nova", async () => {
    await app.say("longa", answer("Gosto de tâmaras", { text: `Anotado. ${"palavra ".repeat(2500)}` }));
    const restart = async (change?: (config: string) => string) => { app.close(); await gw.restart(change); app = await pair(gw); };
    const knows = async (request: string) => {
      await app.say("longa", request);
      assert.match(claude.requests.at(-1)!.body, /Gosto de tâmaras/, request);
    };
    await knows("Cria uma planilha com a primeira lista");
    // Uma atualização que mude as ferramentas.
    await restart((config) => config.replace('"agents_list",', ""));
    await knows("Cria uma planilha com a segunda lista");
    assert.match(gw.log(), /cli session reset: .*reason=prompt-tools/);
    // Uma mudança de VM: as sessões do Claude não vão nas cópias de segurança.
    await restart();
    rmSync(join(dirname(gw.dataDir), ".claude/projects"), { recursive: true });
    await knows("Cria uma planilha com a terceira lista");
    assert.match(gw.log(), /cli session reset: .*reason=missing-transcript/);
  });

  test("com os gratuitos esgotados, responde o Haiku", async () => {
    free.exhaust(true);
    try {
      const before = claude.requests.length;
      await app.say("fim", "Qual é a capital da Austrália?");
      assert.deepEqual(claude.requests.slice(before).map((r) => r.model), ["claude-haiku-5-5"]);
      await app.say("outra", "Qual é a capital do Canadá?");
      assert.equal(claude.requests.at(-1)!.model, "claude-haiku-5-5");
      // Não volta a tentar o que acabou de recusar.
      assert.doesNotMatch(free.lastBody(), /capital do Canadá/);
    } finally {
      free.exhaust(false);
    }
  });

  test("reiniciar não dá perguntas novas, e no fim do limite responde o gratuito", async () => {
    app.close();
    await gw.restart((config) => config.replace('"astro-policy": {', '"astro-models": { config: { extraPerDay: 3 } }, "astro-policy": {'));
    app = await pair(gw);
    await app.say("limite", MATHS);
    assert.match(gw.log(), /foi para o Pro \(3 de 3 hoje\)/);
    const before = claude.requests.length;
    await app.say("limite", "Comprei dois livros a 12 euros e um caderno a 7. Quanto paguei?");
    assert.equal(claude.requests.length, before);
    assert.match(free.lastRequest(), /Comprei dois livros/);
    assert.match(gw.log(), /não foi para o Pro \(3 de 3 hoje\)/);
  });

  test("se o Pro recusar uma destas, responde logo o gratuito, e a seguinte já nem o tenta", async () => {
    app.close();
    await gw.restart((config) => config.replace("extraPerDay: 3", "extraPerDay: 9"));
    app = await pair(gw);
    claude.exhaust("You've hit your session limit · resets 3pm (UTC)");
    try {
      await app.say("recusa", answer("Tenho 30 euros e gastei 7 no almoço e 10 no táxi. Quanto sobra?", { text: "Sobram treze." }));
      assert.doesNotMatch(free.lastBody(), /This turn failed/);
      assert.match(JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:recusa", limit: 4 })), /Sobram treze/);
      const before = claude.requests.length;
      await app.say("recusa", answer("Tenho 40 euros e gastei 7 no almoço e 10 no táxi. Quanto sobra?", { text: "Sobram vinte e três." }));
      assert.equal(claude.requests.length, before);
    } finally {
      claude.exhaust(undefined);
    }
  });
});
