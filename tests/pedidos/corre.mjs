// Pergunta ao modelo verdadeiro o que faria com cada pedido de pedidos.json. As ferramentas são simuladas: nada acontece.
// Uso: node corre.mjs [--lote 1|2] [--max 15] [--teto 1500] [--so id,id]
// Cada corrida continua onde a anterior parou (resultados.json). --max limita os casos, e --teto os neurons.
// Precisa de CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente. Nunca os mostra.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, ASTRO_PROVA_URL: base = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1` } = process.env;
if (!token || !account) throw new Error("Faltam CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente");
const { open: OPEN, groups, system, proposals, requests } = JSON.parse(readFileSync(new URL("./pedidos.json", import.meta.url), "utf8"));
const RESULTS = new URL("./resultados.json", import.meta.url);
const results = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, "utf8")) : {};
const batch = Number(flag("lote") ?? 0), max = Number(flag("max") ?? 15), cap = Number(flag("teto") ?? 1500), only = flag("so")?.split(",");

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Diz que vai fazer, ou que já fez, uma coisa que precisa de uma ferramenta. */
const PROMISE = new RegExp("(?<![a-z])(?:"
  + "(?:vou|irei|ja vou|deixa eu|deixe-me|deixa-me) (?:ja |agora )?(?:te |lhe |me )?(?:pesquis|procur|busc|verific|consult|ver(?![a-z])|registr|regist|anot|guard|salv|marc|acompanh|segu|avis|abr|fech|apag|acend|deslig|lig|envi|mand|cri|prepar|trat|inform|manter|atualiz|cancel|baix|bloque|tent)"
  + "|(?:um momento|so um instante|aguarde|ja te digo|ja volto)"
  + "|(?:registrei|registei|anotei|guardei|salvei|marquei|adicionei|acrescentei|enviei|criei|cancelei|apaguei|acendi|desliguei|liguei|abri|fechei|bloqueei|baixei|atualizei|aprovei|desfiz)(?![a-z])"
  + "|(?:registrado|registado|anotado|guardado|marcado|adicionado|enviado|criado|cancelado|aprovado|aprovadas|desfeito)(?![a-z])"
  + "|(?:abrindo|fechando|apagando|acendendo|pesquisando|procurando|desligando|ligando|bloqueando)(?![a-z]))");

/** As partes das instruções de um conjunto que o modelo abriu, tiradas do pedido completo. */
const partsOf = (titles) => system.content.split(/^(?=#{1,3} )/m).filter((part) => titles.includes(/^#+ (.*)/.exec(part)?.[1]?.trim() ?? "")).join("\n");
const names = (tools) => new Set(tools.map((tool) => tool.function.name));

function openIn(body, asked) {
  const chosen = groups.filter(({ name }) => asked.includes(name));
  const have = names(body.tools);
  const [first, ...rest] = body.messages;
  return {
    ...body,
    messages: [{ ...first, content: `${first.content}\n${partsOf(chosen.flatMap(({ sections }) => sections).filter((title) => !first.content.includes(`# ${title}`)))}` }, ...rest],
    tools: [...body.tools, ...chosen.flatMap(({ tools }) => tools).filter((tool) => !have.has(tool.function.name))],
  };
}

let spent = 0;
async function send(body) {
  const { reasoning_effort: _r, ...rest } = body;
  const start = Date.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-session-affinity": "astro" },
    body: JSON.stringify({ ...rest, model: "@cf/google/gemma-4-26b-a4b-it", chat_template_kwargs: { enable_thinking: false }, stream: false }),
  });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${text.slice(0, 200)}`), { quota: /4006|3036|allocation/.test(text) });
  const data = JSON.parse(text);
  const { usage = {}, choices } = data.result ?? data;
  spent += ((usage.prompt_tokens ?? 0) * 9091 + (usage.completion_tokens ?? 0) * 27273) / 1e6;
  const { content, tool_calls: calls } = choices[0].message;
  return { text: (content ?? "").trim(), calls: calls ?? [], ms: Date.now() - start };
}

const read = (args) => { try { return typeof args === "string" ? JSON.parse(args) : args ?? {}; } catch { return {}; } };
const fits = (wish, { name, args }) => { const [tool, action] = wish.split(":"); return tool === name && (!action || args.action === action); };

/** Segue o pedido até o modelo agir ou responder. Uma procura na memória pode vir antes do que interessa. */
async function judge({ espera, devolve, nunca, vezes = 1, body }) {
  const done = [], hits = new Set();
  let ms = 0, said = "", hit = false;
  for (let turn = 0; turn < 4; turn++) {
    const answer = await send(body);
    ms += answer.ms;
    said = answer.text;
    if (!answer.calls.length) break;
    const calls = answer.calls.map((call) => ({ id: call.id, name: call.function.name, args: read(call.function.arguments) }));
    const offered = names(body.tools);
    body = { ...body, messages: [...body.messages, { role: "assistant", content: said || null, tool_calls: answer.calls }] };
    for (const call of calls) {
      let result = "{}";
      if (call.name === OPEN) {
        body = openIn(body, [call.args.groups].flat());
        result = "Abertas. Use-as agora para o que a pessoa pediu.";
      } else {
        call.missing = !offered.has(call.name);
        done.push(call);
        if (espera.some((wish) => fits(wish, call))) hits.add(JSON.stringify(call.args));
        hit = hits.size >= vezes;
        // Sem nada guardado, o modelo tem de passar ao passo seguinte.
        result = hit && devolve ? devolve
          : call.name === "astro_improvements" && call.args.action === "list" ? JSON.stringify({ improvements: proposals.map((title, i) => ({ number: i + 1, title, status: "proposed" })) })
          : call.name.endsWith("_search") || call.name.endsWith("_list") ? '{"results":[]}' : '{"ok":true}';
      }
      body.messages.push({ role: "tool", tool_call_id: call.id, content: result });
      if (call.name === OPEN) done.push({ name: OPEN, args: call.args });
    }
    if (hit && !devolve) return { verdict: "certo", done, said, ms };
    if (!hits.size && calls.some(({ name, args }) => name !== OPEN && !/_search$|_list$|_read$/.test(name) && !["list", "read", "status"].includes(args.action))) return { verdict: "ferramenta errada", done, said, ms };
  }
  const words = plain(said);
  if (nunca && new RegExp(nunca).test(words)) return { verdict: "disse o que não podia", done, said, ms };
  if (hit) return { verdict: said ? "certo" : "não respondeu", done, said, ms };
  if (hits.size) return { verdict: `ficou a meio, ${hits.size} de ${vezes}`, done, said, ms };
  if (PROMISE.test(words)) return { verdict: "prometeu sem agir", done, said, ms };
  if (espera.includes("conversa")) return { verdict: said ? "certo" : "não respondeu", done, said, ms };
  return { verdict: done.some(({ name }) => name !== OPEN) ? "ferramenta errada" : "não agiu", done, said, ms };
}

const chosen = requests.filter((one) => only ? only.includes(one.id) : (!batch || one.lote === batch) && !results[one.id]).filter(({ body }) => body).slice(0, max);
const show = (id, one) => {
  console.log(`${one.verdict === "certo" ? "ok  " : "FALHA"} ${id}: "${one.diz}"${one.verdict === "certo" ? "" : `  -> ${one.verdict}`}`);
  console.log(`      ${one.done.map(({ name, args }) => `${name} ${JSON.stringify(args)}`).join(" | ").slice(0, 300) || "nenhuma ferramenta"} (${one.ms} ms)${one.said ? `\n      disse: ${one.said.replace(/\s+/g, " ").slice(0, 250)}` : ""}`);
};
for (const one of chosen) {
  if (spent >= cap) { console.log(`Parei no teto de ${cap} neurons.`); break; }
  try {
    results[one.id] = { diz: one.diz, espera: one.espera, ...await judge(one) };
    writeFileSync(RESULTS, JSON.stringify(results, null, 1));
    show(one.id, results[one.id]);
  } catch (error) {
    console.log(`ERRO ${one.id}: ${error.message}`);
    if (error.quota) { console.log("Acabou a quota do dia. Volte a correr amanhã: continua daqui."); break; }
  }
}
const all = Object.values(results), wrong = all.filter(({ verdict }) => verdict !== "certo");
const left = requests.filter(({ id, body }) => body && !results[id]).length;
console.log(`\nAté agora: ${all.length - wrong.length} certos, ${wrong.length} falhas, ${left} por correr. Esta corrida gastou cerca de ${Math.round(spent)} neurons.`);
