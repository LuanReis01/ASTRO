/**
 * Escreve os pedidos que o ASTRO real mandaria ao modelo gratuito para cada caso, sem falar com ele: o
 * OpenClaw, os plugins, a casa e a base de dados são os verdadeiros, e o modelo, o Google e o Claude são falsos.
 * Uso, na raiz, depois de "pnpm build": node tests/pedidos/gera.ts pedidos.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createTestDatabase } from "../../packages/memory/test/db/database.ts";
import { rss } from "../../packages/openclaw-watch/test/fake.ts";
import { GROUPS, OPEN } from "../../packages/openclaw-models/src/tools.ts";
import { accountsConfig, startFakeClaude } from "../integration/claude-code.ts";
import { startFakeGoogle } from "../integration/fake-google.ts";
import { startFakeSearch } from "../integration/fake-search.ts";
import { answer, script, startFakeModel } from "../integration/fake-model.ts";
import { startGateway } from "../integration/gateway.ts";
import { startHouse } from "../integration/home/house.ts";
import { pair } from "../integration/paired.ts";
import { CASES, PROPOSALS, WORLD } from "./casos.ts";

interface Tool { readonly type: string; readonly function: { readonly name: string; readonly description: string } }
interface Body { readonly messages: Array<{ readonly role: string; readonly content: unknown; readonly tool_calls?: unknown; readonly tool_call_id?: string }>; readonly tools: Tool[]; readonly [name: string]: unknown }

const target = process.argv[2];
if (!target) throw new Error("Falta o ficheiro de saída.");
const [db, claude, free, google, house] = await Promise.all([createTestDatabase(), startFakeClaude(), startFakeModel(), startFakeGoogle(), startHouse()]);
/** A Internet falsa: tem só o que o caso de agora diz. */
const results: Array<{ url: string; title: string; excerpts: string[] }> = [];
const web = await startFakeSearch(results, new Proxy<Record<string, string>>({ "https://news.google.com/": "" }, {
  get: (pages, page) => String(page).startsWith("https://news.google.com/") && results.length
    ? rss(...results.map(({ title }) => ({ title, source: "Jornal Teste" }))) : pages[String(page)]!,
}));
const { out } = await house.cli(["preparar"]);
for (const line of out.trim().split("\n")) house.env[line.split("=")[0]!] = line.slice(line.indexOf("=") + 1);
await house.cli(["ligar", "luz"], "teste12\n\n\n");
const gw = await startGateway({
  plugin: true, fakeWeb: true, memory: { databaseUrl: db.url, modelBaseUrl: free.baseUrl, ...process.env["ASTRO_MODEL_DIR"] && { modelDir: process.env["ASTRO_MODEL_DIR"] } },
  accounts: { config: accountsConfig(free.baseUrl, "claude", "cloudflare"), env: { PATH: claude.path, CLOUDFLARE_API_TOKEN: "x", ...web.env } },
  env: { ...web.env, ...google.env, ASTRO_HOME_URL: house.url, ASTRO_HOME_TOKEN: house.env["ASTRO_HOME_TOKEN"]! },
});
// Um PC registado e desligado: basta para o modelo ver a ferramenta.
// E o limite do Pro já gasto: o que o ASTRO lhe passaria chega aqui ao gratuito, como no resto desse dia.
await gw.restart((config) => {
  const folder = join(dirname(gw.healthFile), "pc");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "computador.json"), JSON.stringify({ name: "PC de teste", keyHash: "0".repeat(64), since: new Date().toISOString() }));
  return config.replace('"astro-policy": {', '"astro-models": { config: { extraPerDay: 0 } }, "astro-policy": {');
});
const app = await pair(gw, { answer: "deny" });

/** São sempre dez da manhã. Gravado depois da meia-noite, o ASTRO teria de perguntar se "amanhã" é hoje. */
const morning = (body: string) => body.replace(/ às \d\d(:\d\d \()/g, " às 10$1").replace(/(\d{4}-\d\d-\d\d )\d\d(:\d\d GMT)/g, (_, date: string, rest: string) => `${date}10${rest}`);

/** Diz isto e devolve o pedido que chegou ao modelo, ou quem respondeu em vez dele. */
async function ask(session: string, said: string, reply = "Certo.", spot?: object): Promise<Body | "sem modelo" | "claude"> {
  if (spot) await app.request("astro.location.put", { runId: app.nextId(session), ...spot });
  const [before, thought] = [free.requestCount(), claude.requests.length];
  await app.say(session, answer(said, { text: reply }));
  if (free.requestCount() === before) return claude.requests.length > thought ? "claude" : "sem modelo";
  const { headers: _headers, stream_options: _usage, ...options } = free.lastOptions() as Record<string, unknown>;
  return { ...options, messages: JSON.parse(morning(free.lastBody())) } as unknown as Body;
}

// Tudo aberto, para o corredor saber o que juntar quando o modelo abre um conjunto.
const everything = await ask("tudo", "Mostra e-mail, lembrete, lista de tarefas, pesquisa, luz, melhorias, tela, PC, aparelhos no Wi-Fi, tempo, notícias, PDF, procedimento, calculadora, esquece e a conversa de ontem.");
if (typeof everything === "string") throw new Error(`O pedido completo não chegou ao modelo: ${everything}`);
const offered = new Set(everything.tools.map((tool) => tool.function.name));
const absent = GROUPS.flatMap(({ tools }) => tools).filter((name) => !offered.has(name));
if (absent.length) console.log("Sem estas ferramentas:", absent.join(", "));

async function propose() {
  const { rows: [run] } = await db.pool.query("insert into memory.improvement_runs (told_at) values (now()) returning id");
  for (const [i, title] of PROPOSALS.entries()) {
    await db.pool.query(`insert into memory.improvements (number, run_id, title, news, benefit, change, risk, sources)
      values ($1, $2, $3, 'Novidade inventada.', 'Benefício inventado.', 'Mudança inventada.', 'Baixo.', '[]')`, [i + 1, run.id, title]);
  }
}

const DAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
/** Troca {+1} e {quinta} pelas datas de quem grava hoje. */
const dated = (wish: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(wish).map(([name, pattern]) => [name, pattern.replace(/\{(\+\d+|[a-z]+)\}/, (_, when: string) => {
  const today = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date())}T12:00:00Z`);
  const ahead = when.startsWith("+") ? Number(when) : (DAYS.indexOf(when) - today.getUTCDay() + 7) % 7 || 7;
  return new Date(today.getTime() + ahead * 86_400_000).toISOString().slice(0, 10);
})]));
const FAILED = /^\s*\{\s*"status"\s*:\s*"(?:error|failed)"/;
/** Faz a chamada a sério e devolve o erro que o modelo recebe. Depois de ler a Internet, uma tarefa
 * agendada e o calendário pedem autorização, que aqui se recusa. Um lembrete com as palavras da pessoa já não a pede, mas a recusa é igual. */
async function failureOf(id: string, [tool, args]: NonNullable<(typeof CASES)[number]["falha"]>): Promise<string> {
  const from = free.requestCount();
  await app.say(`falha-${id}`, script("Faz isto, e se não der diz.",
    ...tool === "astro_agenda_create" || tool === "astro_calendar_create" ? [{ tool: "web_search", args: { query: "receitas de bolo" } }] : [], { tool, args: { ...args } }));
  const result = (JSON.parse(free.lastBody()) as Body["messages"]).findLast(({ role }) => role === "tool");
  if (free.requestCount() === from || !result) throw new Error(`${id}: a ferramenta não respondeu`);
  const text = typeof result.content === "string" ? result.content : (result.content as Array<{ text?: string }>).map((part) => part.text ?? "").join("\n");
  if (!FAILED.test(text)) throw new Error(`${id}: a ferramenta devia falhar, e respondeu ${text.slice(0, 200)}`);
  return text;
}
/** As notícias ou a pesquisa que o ASTRO já fez, sem esperar pelo modelo. */
const ready = (got: Awaited<ReturnType<typeof ask>>) => typeof got !== "string" && /já feita agora para este pedido|lidas agora para este pedido/.test(JSON.stringify(got.messages.slice(-2)));
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const requests: Array<Record<string, unknown>> = [];
// As que têm propostas ficam para o fim: depois de existirem, vão no contexto de todas as mensagens.
let proposed = false;
for (const one of [...CASES].sort((a, b) => Number(a.propostas ?? false) - Number(b.propostas ?? false))) {
  if (one.propostas && !proposed) { proposed = true; await propose(); }
  const { variantes: _v, antes = [], fez, pede, falha, procura, onde, ...rest } = one;
  results.splice(0, Infinity, ...(one.internet ?? []).map(([title, text], i) => ({ url: `https://exemplo.pt/${i + 1}`, title, excerpts: [text] })));
  for (let i = 0; i < antes.length; i += 2) await ask(`caso-${one.id}`, antes[i]!, antes[i + 1]);
  const searched = web.searches.length;
  const got = await ask(`caso-${one.id}`, one.diz, undefined, onde);
  const query = JSON.stringify(web.searches.slice(searched));
  const astray = procura && ready(got) && !new RegExp(procura).test(plain(query)) ? query : undefined;
  const error = falha && await failureOf(one.id, falha);
  if (error) console.log(`   ${falha![0]}: ${error.slice(0, 200)}`);
  if (procura) console.log(`   procurou: ${query.slice(0, 200)}`);
  // Uma volta de antes que foi para o Claude ficou com a frase do Claude falso, e não com a que o caso conta.
  if (typeof got !== "string") {
    let turn = 0;
    for (const [i, message] of got.messages.entries()) {
      if (message.role !== "assistant") continue;
      const told = antes[turn++ * 2 + 1];
      if (told !== undefined && JSON.stringify(message.content).includes("feito pelo Claude")) got.messages[i] = { ...message, content: told };
    }
  }
  if (fez && typeof got !== "string") {
    // A ação de antes, tal como ficaria na conversa: a chamada e o resultado, a seguir à primeira mensagem da pessoa.
    const [name, args, result] = fez;
    const first = got.messages.findIndex(({ role }) => role === "user");
    got.messages.splice(first + 1, 0,
      { role: "assistant", content: null, tool_calls: [{ id: "call_antes", type: "function", function: { name, arguments: JSON.stringify(args) } }] },
      { role: "tool", tool_call_id: "call_antes", content: JSON.stringify(result) });
  }
  requests.push({ ...rest, ...pede && { pede: pede.map(dated) }, ...ready(got) && { pronto: true }, ...astray && { procurou: astray }, ...error && { devolve: error, falhou: true }, ...typeof got === "string" ? { quem: got } : { body: got } });
  console.log(one.id.padEnd(20), typeof got === "string" ? got : `${JSON.stringify(got).length} letras, ${got.tools.length} ferramentas${ready(got) ? ", já com a pesquisa" : ""}`);
}
writeFileSync(target, JSON.stringify({
  open: OPEN,
  groups: GROUPS.map(({ name, tools, sections }) => ({ name, sections, tools: everything.tools.filter((tool) => tools.includes(tool.function.name)) })),
  system: everything.messages[0], world: Object.fromEntries(Object.entries(WORLD).map(([name, result]) => [name, JSON.stringify(result)])),
  requests: CASES.map(({ id }) => requests.find((one) => one.id === id)),
}));
app.close();
await gw.stop();
await Promise.all([claude.stop(), free.stop(), google.stop(), house.stop(), web.stop()]);
await db.drop();
process.exit(0);
