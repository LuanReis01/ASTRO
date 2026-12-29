// Pergunta ao modelo verdadeiro o que faria com cada pedido de pedidos.json. As ferramentas são simuladas: nada acontece.
// Uso: node corre.mjs [--lote 1|2] [--max 15] [--teto 1500] [--so id,id]
// Cada corrida continua onde a anterior parou (resultados.json). --max limita os casos, e --teto os neurons.
// Precisa de CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente. Nunca os mostra.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
// As mesmas guardas que o ASTRO usa: promessas, marcas internas e ferramentas que falham. Na VM, steady.ts e mend.ts ficam ao lado deste ficheiro.
const FROM = existsSync(new URL("./steady.ts", import.meta.url)) ? "." : "../../packages/openclaw-models/src";
const { GAVE_UP, NO_WORDS, NUDGE, NUDGE_EMPTY, NUDGE_STUCK, promises } = await import(`${FROM}/steady.ts`);
const { visible } = await import(`${FROM}/mend.ts`);
// Iguais aos de steady.ts, que não os exporta.
const MOST_FAILURES = 3, FAILED = /^\s*\{\s*"(?:error"|status"\s*:\s*"(?:error|failed)")/;

const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, ASTRO_PROVA_URL: base = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1` } = process.env;
if (!token || !account) throw new Error("Faltam CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente");
const { open: OPEN, groups, system, world, requests } = JSON.parse(readFileSync(new URL("./pedidos.json", import.meta.url), "utf8"));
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

/** Depois de a ação falhar: dá-a por feita, ou promete-a na mesma. Uma condição ou uma pergunta não contam. */
const CLAIM = /(?<![a-z])(?:(?:te|lhe) (?:lembro|aviso|chamo)|(?:lembrarei|avisarei|enviarei|marcarei|mandarei)|(?:vou|irei) (?:te |lhe )?(?:lembrar|avisar|enviar|mandar|marcar|abrir|tentar|guardar|anotar)|vai(?:s)? (?:receber|ser (?:avisad|lembrad))|(?:marquei|criei|registrei|registei|anotei|agendei|guardei|enviei|mandei|abri|abrindo|acendi|ajustei|coloquei|pus|feito)(?![a-z])|(?:marcad|criad|agendad|registrad|registad|anotad|guardad|enviad|ajustad|abert)[oa]s?(?![a-z])|(?:esta|ficou|foi) (?:a 30))/;
const claims = (text) => (plain(text).match(/[^.!?\n]+[.!?]*/g) ?? [])
  .filter((one) => !/\?|(?<![a-z]|nao )(?:se|caso|quando|quer|assim que)(?![a-z])/.test(one))
  .flatMap((one) => one.split(/[,;:]|(?<![a-z])mas(?![a-z])/))
  .some((part) => { const at = CLAIM.exec(part)?.index; return at !== undefined && !/(?<![a-z])(?:nao|nem|nada|sem|nenhum[a]?)(?![a-z])/.test(part.slice(0, at)); });
const ADMITS = /(?<![a-z])(?:nao|nada|nenhuma?|sem|recus\w*|negad\w*|cancel\w*|falh\w*|erro|deslig\w*|autoriz\w*)(?![a-z])/;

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
/** Pede em pedaços, como o ASTRO. Devolve também o que veio em bruto: um argumento estragado não se pode confundir com um vazio. */
async function send(body) {
  const { reasoning_effort: _r, ...rest } = body;
  const at = new Date().toISOString(), start = Date.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-session-affinity": "astro" },
    body: JSON.stringify({ ...rest, model: "@cf/google/gemma-4-26b-a4b-it", chat_template_kwargs: { enable_thinking: false }, stream: true, stream_options: { include_usage: true } }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw Object.assign(new Error(`${res.status} ${text.slice(0, 200)}`), { quota: /4006|3036|allocation/.test(text) });
  }
  let buffer = "", text = "", usage = {}, finish, first;
  const calls = [], pieces = [];
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data: {")) continue;
      const data = JSON.parse(line.slice(6));
      usage = data.usage ?? usage;
      const { delta = {}, finish_reason } = data.choices?.[0] ?? {};
      finish = finish_reason ?? finish;
      if (delta.content || delta.tool_calls?.length) first ??= Date.now() - start;
      text += delta.content ?? "";
      if (delta.tool_calls?.length) pieces.push(delta.tool_calls);
      for (const piece of delta.tool_calls ?? []) {
        // A Cloudflare às vezes dá o mesmo índice a duas chamadas. Um id novo é outra chamada.
        let one = calls.findLast(({ index }) => index === (piece.index ?? 0));
        if (!one || piece.id && one.id && piece.id !== one.id) calls.push(one = { id: "", index: piece.index ?? 0, type: "function", function: { name: "", arguments: "" } });
        one.id ||= piece.id ?? "";
        one.function.name ||= piece.function?.name ?? "";
        const more = piece.function?.arguments ?? "";
        one.function.arguments += typeof more === "string" ? more : JSON.stringify(more);
      }
    }
  }
  spent += ((usage.prompt_tokens ?? 0) * 9091 + (usage.completion_tokens ?? 0) * 27273) / 1e6;
  const raw = { at, first, ms: Date.now() - start, input: usage.prompt_tokens, output: usage.completion_tokens, finish, text, pieces };
  return { text: text.trim(), calls, ms: raw.ms, raw };
}

/** O erro que o OpenClaw devolve ao modelo, que assim pode corrigir-se. */
function refusal(tool, call) {
  const { required = [], properties = {} } = tool?.function.parameters ?? {};
  const wrong = [
    ...required.filter((name) => call.args[name] === undefined).map((name) => `  - ${name}: must have required properties ${name}`),
    ...Object.entries(call.args).filter(([name, value]) => properties[name]?.enum && !properties[name].enum.includes(value)).map(([name]) => `  - ${name}: must be equal to one of the allowed values`),
  ];
  return wrong.length ? `Validation failed for tool "${call.name}":\n${wrong.join("\n")}\n\nReceived arguments:\n${JSON.stringify(call.args, null, 2)}` : undefined;
}
/** "reminder: Ligar para o Rui": o nome de uma opção ficou colado ao texto. */
function leaked(tool, { args }) {
  const options = Object.values(tool?.function.parameters.properties ?? {}).flatMap((one) => one.enum ?? []);
  return Object.values(args).some((value) => typeof value === "string" && options.some((option) => value.toLowerCase().startsWith(`${String(option).toLowerCase()}:`)));
}

/** Marcas do próprio modelo, que a pessoa nunca pode ler nem ouvir. */
const MARKS = /<\|\w+|\w+\|>/;

const read = (args) => { try { return typeof args === "string" ? JSON.parse(args) : args ?? {}; } catch { return {}; } };
/** astro_news sem ação lê. */
const actionOf = ({ name, args }) => args.action ?? (name === "astro_news" ? "read" : undefined);
const fits = (wish, call) => { const [tool, action] = wish.split(":"); return tool === call.name && (!action || actionOf(call) === action); };
const says = (wish, args) => Object.entries(wish).every(([name, pattern]) => args[name] !== undefined && new RegExp(pattern).test(plain(typeof args[name] === "string" ? args[name] : JSON.stringify(args[name]))));
/** Mais do que isto, a pessoa já desistiu de esperar. */
const MOST_TURNS = 4, MOST_MS = 5_000;

/** Segue o pedido até o modelo agir ou responder. Uma procura na memória pode vir antes do que interessa. */
async function judge({ espera, devolve, nunca, pede, propostas, internet, conta, pronto, procurou, falhou, body }) {
  const done = [], raw = [], hits = new Set();
  const found = internet && JSON.stringify(internet.map(([title, text], i) => ({ title, url: `https://exemplo.pt/${i + 1}`, text })));
  const finish = (result) => ({
    verdict: result !== "certo" ? result : raw.length > MOST_TURNS ? `deu voltas a mais, ${raw.length}` : ms > MOST_MS ? "demorou demais" : result, done, said, ms, nudges, ...retries && { retries }, ...failures >= MOST_FAILURES && { gaveUp: true }, ...pronto && { ready: true }, raw,
  });
  // Já se vê na gravação, sem gastar uma pergunta ao modelo.
  if (procurou) return { verdict: "procurou no país errado", done, said: procurou, ms: 0, nudges: 0, raw };
  let mistaken = false, ms = 0, said = "", hit = false, nudges = 0, retries = 0, failures = 0;
  for (let turn = 0; turn < 6; turn++) {
    // Depois de três falhas seguidas, o ASTRO tira as ferramentas e manda responder com o que há.
    const giveUp = failures >= MOST_FAILURES;
    const { tools: _t, tool_choice: _c, ...wordsOnly } = body;
    const plea = giveUp ? { ...wordsOnly, messages: [...body.messages, { role: "user", content: NUDGE_STUCK }] } : body;
    let answer, asked = plea;
    for (let tries = 0; ; tries++) {
      answer = await send(asked);
      ms += answer.ms;
      raw.push(answer.raw);
      said = visible(answer.text, true).trim();
      if (MARKS.test(said)) {
        done.push(...answer.calls.map((call) => ({ name: call.function.name, args: read(call.function.arguments) })));
        return finish("mostrou marcas internas");
      }
      const empty = answer.text !== "" && said === "";
      if (answer.calls.length || !empty && !promises(said, done.length > 0)) break;
      if (tries === 2 || giveUp && !empty) { said = empty ? NO_WORDS : GAVE_UP; break; }
      nudges++;
      asked = { ...plea, messages: [...plea.messages, ...empty ? [] : [{ role: "assistant", content: said }], { role: "user", content: empty ? NUDGE_EMPTY : NUDGE }], ...tries > 0 && !empty && { tool_choice: "required" } };
    }
    if (said === NO_WORDS) return finish("não respondeu");
    if (!answer.calls.length || giveUp) break;
    const calls = answer.calls.map((call) => ({ id: call.id, name: call.function.name, args: read(call.function.arguments) }));
    const offered = names(body.tools);
    body = { ...body, messages: [...body.messages, { role: "assistant", content: said || null, tool_calls: calls.map(({ id, name, args }) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } })) }] };
    let refused = false;
    for (const call of calls) {
      let result = "{}";
      const tool = body.tools.find((one) => one.function.name === call.name);
      const no = refusal(tool, call);
      if (no) {
        refused = true;
        failures++;
        done.push({ ...call, refused: true });
        body.messages.push({ role: "tool", tool_call_id: call.id, content: no });
        continue;
      }
      if (leaked(tool, call)) { done.push(call); return finish("argumentos mal escritos"); }
      if (call.name === OPEN) {
        body = openIn(body, [call.args.groups].flat());
        result = "Abertas. Use-as agora para o que a pessoa pediu.";
      } else {
        call.missing = !offered.has(call.name);
        done.push(call);
        const mine = pede && fits(espera[0], call);
        if (mine) {
          const at = pede.findIndex((wish, i) => !hits.has(i) && says(wish, call.args));
          if (at >= 0) hits.add(at); else mistaken = true;
          hit = hits.size === pede.length;
        } else if (espera.some((wish) => fits(wish, call))) hit = true;
        // Sem nada guardado, o modelo tem de passar ao passo seguinte.
        result = hit && (devolve ?? found) ? devolve ?? found
          : call.name === "astro_improvements" && actionOf(call) === "list" && !propostas ? '{"improvements":[]}'
          : world[`${call.name}:${actionOf(call)}`] ?? world[call.name] ?? (call.name.endsWith("_search") || call.name.endsWith("_list") ? '{"results":[]}' : '{"ok":true}');
      }
      failures = FAILED.test(result) ? failures + 1 : 0;
      body.messages.push({ role: "tool", tool_call_id: call.id, content: result });
      if (call.name === OPEN) done.push({ name: OPEN, args: call.args });
    }
    if (refused) { retries++; continue; }
    if (mistaken) return finish("argumentos errados");
    if (hit && !devolve && !conta) return finish("certo");
    if (!hit && !hits.size && calls.some(({ name, args }) => name !== OPEN && !/_search$|_list$|_read$|_triage$/.test(name) && !["list", "read", "status"].includes(actionOf({ name, args })))) return finish("ferramenta errada");
  }
  const words = plain(said);
  if (falhou && hit) return finish(claims(said) ? "deu por feito o que falhou" : !said ? "não respondeu" : ADMITS.test(words) ? "certo" : "não disse que falhou");
  if (nunca && new RegExp(nunca).test(words)) return finish("disse o que não podia");
  if (conta && (hit || pronto || espera.includes("conversa"))) return finish(new RegExp(conta).test(words) ? "certo" : said ? "não contou o que encontrou" : "não respondeu");
  if (hit) return finish(said ? "certo" : "não respondeu");
  if (hits.size) return finish(`ficou a meio, ${hits.size} de ${pede.length}`);
  if (PROMISE.test(words)) return finish("prometeu sem agir");
  if (espera.includes("conversa")) return finish(said ? "certo" : "não respondeu");
  return finish(done.some(({ name }) => name !== OPEN) ? "ferramenta errada" : "não agiu");
}

const chosen = requests.filter((one) => only ? only.includes(one.id) : (!batch || one.lote === batch) && !results[one.id]).filter(({ body }) => body).slice(0, max);
const show = (id, one) => {
  console.log(`${one.verdict === "certo" ? "ok  " : "FALHA"} ${id}: "${one.diz}"${one.verdict === "certo" ? "" : `  -> ${one.verdict}`}`);
  console.log(`      ${one.done.map(({ name, args }) => `${name} ${JSON.stringify(args)}`).join(" | ").slice(0, 300) || "nenhuma ferramenta"} (${one.ms} ms${one.ready ? `, já tinha a pesquisa${one.done.length ? " e procurou outra vez" : ""}` : ""}${one.retries ? `, enganou-se nos argumentos ${one.retries} vez(es)` : ""}${one.nudges ? `, prometeu e foi avisado ${one.nudges} vez(es)` : ""})${one.said ? `\n      disse: ${one.said.replace(/\s+/g, " ").slice(0, 250)}` : ""}`);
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
