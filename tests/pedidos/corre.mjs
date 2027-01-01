// Pergunta ao modelo verdadeiro o que faria com cada pedido de pedidos.json. As ferramentas são simuladas: nada acontece.
// Uso: node corre.mjs [--lote 1|2] [--max 15] [--teto 1500] [--dia 2000] [--so id,id [--repetir]]
// Cada corrida continua onde a anterior parou (resultados.json). --max limita os casos, e --teto os neurons.
// --dia é o máximo em 24 horas, somando todas as corridas (gasto.json), para a pessoa ficar sempre com quota.
// --so segue a ordem da lista e salta os que já correram com esta gravação, menos com --repetir.
// Precisa de CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente. Nunca os mostra.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
// A guarda do ASTRO, a verdadeira: promessas, marcas internas, ferramentas que falham e respostas lentas. Na VM, steady.ts, mend.ts, outcome.ts e slips.ts ficam ao lado deste ficheiro.
const { steady } = await import(existsSync(new URL("./steady.ts", import.meta.url)) ? "./steady.ts" : "../../packages/openclaw-models/src/steady.ts");
// O que o ASTRO recusa antes de agir: espaços por preencher, e fazer já o que era para guardar.
const { slipOf } = await import(existsSync(new URL("./slips.ts", import.meta.url)) ? "./slips.ts" : "../../packages/policy/src/slips.ts");

const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, ASTRO_PROVA_URL: base = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1` } = process.env;
if (!token || !account) throw new Error("Faltam CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente");
const { open: OPEN, groups, system, world, requests } = JSON.parse(readFileSync(new URL("./pedidos.json", import.meta.url), "utf8"));
const RESULTS = new URL("./resultados.json", import.meta.url);
const results = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, "utf8")) : {};
const batch = Number(flag("lote") ?? 0), max = Number(flag("max") ?? 15), cap = Number(flag("teto") ?? 1500), day = Number(flag("dia") ?? 2000), only = flag("so")?.split(",");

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
  // Como em slim.ts: só ficam por abrir os conjuntos fechados.
  const left = (tool) => {
    const { groups: list } = tool.function.parameters.properties;
    const names = list.items.enum.filter((name) => !asked.includes(name));
    return names.length ? [{ ...tool, function: { ...tool.function,
      description: tool.function.description.split("\n").filter((line) => !asked.some((name) => line.startsWith(`- ${name}:`))).join("\n"),
      parameters: { ...tool.function.parameters, properties: { groups: { ...list, items: { ...list.items, enum: names } } } } } }] : [];
  };
  const [first, ...rest] = body.messages;
  return {
    ...body,
    messages: [{ ...first, content: `${first.content}\n${partsOf(chosen.flatMap(({ sections }) => sections).filter((title) => !first.content.includes(`# ${title}`)))}` }, ...rest],
    tools: [...body.tools.flatMap((tool) => tool.function.name === OPEN ? left(tool) : [tool]), ...chosen.flatMap(({ tools }) => tools).filter((tool) => !have.has(tool.function.name))],
  };
}

let spent = 0;
const cost = (input, output) => (input * 9091 + output * 27273) / 1e6;
/** As mensagens de um pedido no formato do OpenClaw, que é o que a guarda lê, passadas ao da Cloudflare. */
const wire = ({ raw, role, content, toolCallId }) => raw
  ?? (role === "user" ? { role, content }
    : role === "toolResult" ? { role: "tool", tool_call_id: toolCallId, content: content.map(({ text }) => text).join("\n") }
      : { role, content: content.filter(({ type }) => type === "text").map(({ text }) => text).join("") || null, ...content.some(({ type }) => type === "toolCall") && {
        tool_calls: content.filter(({ type }) => type === "toolCall").map(({ id, name, arguments: args }) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } })),
      } });

/**
 * Pede em pedaços, como o ASTRO, e entrega os acontecimentos que o OpenClaw entregaria. Guarda em "raw" o que veio em
 * bruto: um argumento estragado não se pode confundir com um vazio.
 */
async function* ask(body, context, options, raw) {
  const { reasoning_effort: _r, tools: _t, tool_choice, ...rest } = body;
  let payload = {
    ...rest, messages: context.messages.map(wire), ...context.tools && { tools: context.tools.map(({ raw }) => raw), ...tool_choice && { tool_choice } },
    model: "@cf/google/gemma-4-26b-a4b-it", chat_template_kwargs: { enable_thinking: false }, stream: true, stream_options: { include_usage: true },
  };
  payload = await options.onPayload?.(payload) ?? payload;
  const start = Date.now(), sent = JSON.stringify(payload);
  const one = { at: new Date().toISOString(), ms: 0, text: "", pieces: [], stopped: true };
  raw.push(one);
  const message = { role: "assistant", content: [], stopReason: "stop" };
  const calls = [];
  let usage;
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST", signal: AbortSignal.any([options.signal, AbortSignal.timeout(60_000)]),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-session-affinity": "astro" }, body: sent,
    });
    if (!res.ok) {
      const text = await res.text();
      one.error = `${res.status} ${text.slice(0, 200)}`;
      one.quota = /4006|3036|allocation/.test(text);
      throw new Error(one.error);
    }
    yield { type: "start", partial: message };
    let buffer = "";
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data: {")) continue;
        const data = JSON.parse(line.slice(6));
        usage = data.usage ?? usage;
        const { delta = {}, finish_reason } = data.choices?.[0] ?? {};
        one.finish = finish_reason ?? one.finish;
        if (delta.content || delta.tool_calls?.length) one.first ??= Date.now() - start;
        if (delta.content) {
          one.text += delta.content;
          let at = message.content.findIndex(({ type }) => type === "text");
          if (at < 0) {
            at = message.content.push({ type: "text", text: "" }) - 1;
            yield { type: "text_start", contentIndex: at, partial: message };
          }
          message.content[at].text += delta.content;
          yield { type: "text_delta", contentIndex: at, delta: delta.content, partial: message };
        }
        if (delta.tool_calls?.length) one.pieces.push(delta.tool_calls);
        for (const piece of delta.tool_calls ?? []) {
          // A Cloudflare às vezes dá o mesmo índice a duas chamadas. Um id novo é outra chamada, como fica depois de mend.ts.
          let call = calls.findLast(({ index }) => index === (piece.index ?? 0));
          if (!call || piece.id && call.part.id && piece.id !== call.part.id) {
            const part = { type: "toolCall", id: piece.id ?? `call_${calls.length}`, name: piece.function?.name ?? "", arguments: {} };
            call = { index: piece.index ?? 0, part, at: message.content.push(part) - 1, json: "" };
            calls.push(call);
            yield { type: "toolcall_start", contentIndex: call.at, partial: message };
          }
          call.part.name ||= piece.function?.name ?? "";
          const more = piece.function?.arguments ?? "", delta = typeof more === "string" ? more : JSON.stringify(more);
          call.json += delta;
          if (delta) yield { type: "toolcall_delta", contentIndex: call.at, delta, partial: message };
        }
      }
    }
    one.stopped = false;
  } finally {
    one.ms = Date.now() - start;
    one.input = usage?.prompt_tokens;
    one.output = usage?.completion_tokens;
    // Um pedido parado a meio não diz o que gastou: conta-se por alto, a três letras por token.
    if (!one.error) spent += usage ? cost(usage.prompt_tokens ?? 0, usage.completion_tokens ?? 0) : cost(sent.length / 3, one.text.length / 3);
  }
  for (const [at, part] of message.content.entries()) if (part.type === "text") yield { type: "text_end", contentIndex: at, content: part.text, partial: message };
  for (const { at, part, json } of calls) {
    part.arguments = read(json);
    yield { type: "toolcall_end", contentIndex: at, toolCall: part, partial: message };
  }
  message.stopReason = calls.length ? "toolUse" : "stop";
  yield { type: "done", reason: message.stopReason, message };
}

/** Uma resposta, já depois de a guarda do ASTRO a ver. */
async function send(body, turn, raw) {
  const start = Date.now(), notes = { promised: 0 };
  const guarded = steady((_model, context, options) => ask(body, context, options, raw), {
    slow() { notes.slow = true; }, split() {}, stuck() { notes.stuck = true; }, promised() { notes.promised++; }, timed() {},
  });
  const from = raw.length;
  const answer = await guarded({}, { tools: body.tools.map((raw) => ({ name: raw.function.name, raw })), messages: [...body.messages.map((one) => ({ role: one.role, content: one.content ?? "", raw: one })), ...turn] }, {}).result();
  if (answer.stopReason === "error") throw Object.assign(new Error(answer.errorMessage), { quota: raw.slice(from).some(({ quota }) => quota) });
  return {
    message: answer, ms: Date.now() - start, notes,
    text: answer.content.filter(({ type }) => type === "text").map(({ text }) => text).join("").trim(),
    calls: answer.content.filter(({ type }) => type === "toolCall").map(({ id, name, arguments: args }) => ({ id, name, args })),
  };
}

/** O erro que o OpenClaw devolve ao modelo, que assim pode corrigir-se. */
function refusal(tool, call) {
  const { required = [], properties = {} } = tool?.function.parameters ?? {};
  const wrong = [
    ...required.filter((name) => call.args[name] === undefined).map((name) => `  - ${name}: must have required properties ${name}`),
    ...Object.entries(call.args).flatMap(([name, value]) => Array.isArray(value) && properties[name]?.items?.enum
      ? value.flatMap((one, i) => properties[name].items.enum.includes(one) ? [] : [`  - ${name}.${i}: must be equal to one of the allowed values`]) : []),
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
async function judge({ diz, espera, devolve, nunca, pede, propostas, internet, conta, pronto, procurou, falhou, body }) {
  const done = [], raw = [], turn = [], hits = new Set();
  const found = internet && JSON.stringify(internet.map(([title, text], i) => ({ title, url: `https://exemplo.pt/${i + 1}`, text })));
  /** Os pedidos repetidos por lentidão correm ao mesmo tempo: não são mais voltas. */
  const rounds = () => raw.filter(({ stopped }) => !stopped).length;
  const finish = (result) => ({
    verdict: result !== "certo" ? result : rounds() > MOST_TURNS ? `deu voltas a mais, ${rounds()}` : ms > MOST_MS ? "demorou demais" : result, done, said, ms, nudges, ...retries && { retries }, ...stuck && { gaveUp: true }, ...slow && { slow }, ...pronto && { ready: true }, raw,
  });
  // Já se vê na gravação, sem gastar uma pergunta ao modelo.
  if (procurou) return { verdict: "procurou no país errado", done, said: procurou, ms: 0, nudges: 0, raw };
  let mistaken = false, ms = 0, said = "", hit = false, nudges = 0, retries = 0, stuck = false, slow = 0;
  for (let round = 0; round < 6; round++) {
    const answer = await send(body, turn, raw);
    ms += answer.ms;
    nudges += answer.notes.promised;
    stuck ||= answer.notes.stuck === true;
    slow += answer.notes.slow ? 1 : 0;
    said = answer.text;
    const { calls } = answer;
    if (MARKS.test(said)) {
      done.push(...calls);
      return finish("mostrou marcas internas");
    }
    if (!calls.length) break;
    const offered = names(body.tools);
    turn.push(answer.message);
    const reply = (id, content) => turn.push({ role: "toolResult", toolCallId: id, content: [{ type: "text", text: content }] });
    let refused = false;
    for (const call of calls) {
      let result = "{}";
      const tool = body.tools.find((one) => one.function.name === call.name);
      const slip = slipOf(call.name, call.args, diz, offered.has("astro_home_routine"));
      const no = refusal(tool, call) || (slip && JSON.stringify({ status: "error", error: slip }));
      if (no) {
        refused = true;
        done.push({ ...call, refused: true });
        reply(call.id, no);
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
      reply(call.id, result);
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

const mark = ({ body }) => createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 12);
const chosen = (only
  ? only.map((id) => requests.find((one) => one.id === id) ?? (() => { throw new Error(`Não há nenhum caso ${id}`); })())
    .filter((one) => process.argv.includes("--repetir") || results[one.id]?.gravado !== mark(one))
  : requests.filter((one) => (!batch || one.lote === batch) && !results[one.id])).filter(({ body }) => body).slice(0, max);

const DAY_MS = 24 * 3_600_000, LEDGER = new URL("./gasto.json", import.meta.url);
// Sem registo ainda, conta o que as respostas guardadas gastaram.
const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, "utf8"))
  : Object.values(results).flatMap(({ raw = [] }) => raw.map(({ at, input = 0, output = 0 }) => ({ at, neurons: cost(input, output) })));
const lately = () => ledger.filter(({ at }) => Date.now() - Date.parse(at) < DAY_MS).reduce((sum, { neurons }) => sum + neurons, 0);
/** O que um caso pode ainda gastar: três voltas. */
const ROOM = 170;
const show = (id, one) => {
  console.log(`${one.verdict === "certo" ? "ok  " : "FALHA"} ${id}: "${one.diz}"${one.verdict === "certo" ? "" : `  -> ${one.verdict}`}`);
  console.log(`      ${one.done.map(({ name, args }) => `${name} ${JSON.stringify(args)}`).join(" | ").slice(0, 300) || "nenhuma ferramenta"} (${one.ms} ms${one.ready ? `, já tinha a pesquisa${one.done.length ? " e procurou outra vez" : ""}` : ""}${one.retries ? `, enganou-se nos argumentos ${one.retries} vez(es)` : ""}${one.nudges ? `, prometeu e foi avisado ${one.nudges} vez(es)` : ""})${one.said ? `\n      disse: ${one.said.replace(/\s+/g, " ").slice(0, 250)}` : ""}`);
};
for (const one of chosen) {
  if (spent >= cap) { console.log(`Parei no teto de ${cap} neurons.`); break; }
  if (lately() + ROOM > day) { console.log(`Parei: nas últimas 24 horas as provas gastaram cerca de ${Math.round(lately())} neurons, e o máximo é ${day}.`); break; }
  const before = spent;
  try {
    results[one.id] = { diz: one.diz, espera: one.espera, gravado: mark(one), ...await judge(one) };
    writeFileSync(RESULTS, JSON.stringify(results, null, 1));
    show(one.id, results[one.id]);
  } catch (error) {
    console.log(`ERRO ${one.id}: ${error.message}`);
    if (error.quota) { console.log("Acabou a quota do dia. Volte a correr amanhã: continua daqui."); break; }
  } finally {
    ledger.push({ at: new Date().toISOString(), neurons: spent - before });
    writeFileSync(LEDGER, JSON.stringify(ledger.filter(({ at }) => Date.now() - Date.parse(at) < DAY_MS)));
  }
}
const all = Object.values(results), wrong = all.filter(({ verdict }) => verdict !== "certo");
const left = requests.filter(({ id, body }) => body && !results[id]).length;
console.log(`\nAté agora: ${all.length - wrong.length} certos, ${wrong.length} falhas, ${left} por correr. Esta corrida gastou cerca de ${Math.round(spent)} neurons, e as últimas 24 horas ${Math.round(lately())} de ${day}.`);
