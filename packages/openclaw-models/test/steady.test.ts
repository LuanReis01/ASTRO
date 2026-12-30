import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { drafts, GAVE_UP, greets, intends, NUDGE_EMPTY, NUDGE_INTENT, NUDGE_MAIL, NUDGE_SAVE, NUDGE_UNREAD, nudgeGreeted, NUDGE_STUCK, promises, saved, steady, undoneText, type StreamFn } from "../src/steady.ts";

type Part = { type: "text"; text: string } | { type: "toolCall"; id: string; name: string; arguments: object };
const text = (value: string): Part => ({ type: "text", text: value });
const tool = (name: string): Part => ({ type: "toolCall", id: "1", name, arguments: {} });
const message = (content: Part[]) => ({ role: "assistant", content, stopReason: content.some((p) => p.type === "toolCall") ? "toolUse" : "stop" });

/** Um modelo que responde, por ordem, com cada uma destas respostas, depois de esperar. */
function model(...answers: Array<{ parts: Part[]; wait?: number; pause?: number }>) {
  const requests: Array<{ messages: Array<{ role: string; content: unknown }>; payload: unknown; signal: AbortSignal }> = [];
  const stream = (async (_model: unknown, context: { messages: [] }, options: { signal: AbortSignal; onPayload?: (p: unknown, m: unknown) => unknown }) => {
    const { parts, wait = 0, pause = 0 } = answers[requests.length]!;
    requests.push({ messages: context.messages, payload: await options.onPayload?.({ tool_choice: "auto" }, {}), signal: options.signal });
    return {
      async *[Symbol.asyncIterator]() {
        yield { type: "start", partial: message([]) };
        await new Promise((ok) => setTimeout(ok, wait));
        for (const [contentIndex, part] of parts.entries()) {
          const partial = message(parts.slice(0, contentIndex + 1));
          if (part.type === "text") {
            yield { type: "text_start", contentIndex, partial };
            for (const delta of part.text.match(/\S+\s*/g)!) {
              if (pause) await new Promise((ok) => setTimeout(ok, pause));
              yield { type: "text_delta", contentIndex, delta };
            }
            yield { type: "text_end", contentIndex, content: part.text, partial };
          } else {
            yield { type: "toolcall_start", contentIndex, partial };
            yield { type: "toolcall_end", contentIndex, toolCall: part, partial };
          }
        }
        yield { type: "done", reason: "stop", message: message(parts) };
      },
      result: async () => message(parts),
    };
  }) as unknown as StreamFn;
  return { stream, requests };
}

async function run(answers: Parameters<typeof model>, slowMs = 1_000, results: object[] = [], tools = ["web_search"], hers = "Quero notícias de Cuba") {
  const fake = model(...answers);
  const notes: string[] = [];
  const out = await steady(fake.stream, { slow: () => notes.push("lento"), promised: (again) => notes.push(again ? "outra vez" : "desistiu"), split: () => notes.push("separou"), stuck: () => notes.push("falhou tudo"), timed: () => undefined }, slowMs)(
    { id: "m" } as never, { messages: [{ role: "user", content: hers, timestamp: 0 }, ...results], tools: tools.map((name) => ({ name })) } as never, {});
  const events = [];
  for await (const event of out) events.push(event);
  const said = events.map((event) => event.type === "text_delta" ? event.delta : "").join("");
  return { ...fake, notes, events, said, answer: await out.result() };
}

describe("o modelo gratuito faz o que diz", () => {
  test("reconhece quem só promete", () => {
    for (const one of ["Vou pesquisar as notícias mais recentes sobre os Estados Unidos e Cuba para você.", "Certo, vou verificar isso agora.", "Deixa eu ver.", "Só um instante.", "Claro! Já estou pesquisando.", "Um momento, por favor.", "Ok, vou dar uma olhada.", "Vou tentar de novo.", "Vou pesquisar as melhores opções de aspiradores até 200 euros para te dar uma recomendação precisa. Isso pode demorar uns minutos.", "Vou tentar outra vez mais tarde.", "Estou tentando."]) {
      assert.equal(promises(one), true, one);
    }
  });
  test("não confunde com respostas", () => {
    for (const one of ["Vou lembrar você amanhã às 9h.", "Amanhã não chove.", "Um segundo tem mil milissegundos.", "Vou bem, obrigado! E você?", "Não vou conseguir ver a tela.", "São 22h15.", "Acesa.", "Vou procurar: encontrei 3 resultados.", "Vou tentar resumir. A Lua gira em torno da Terra."]) {
      assert.equal(promises(one), false, one);
    }
  });

  test("dizer que vai registrar ou seguir, sem usar nenhuma ferramenta, também é só prometer", () => {
    for (const one of ["Vou registrar o seu desejo de acompanhar notícias.", "Vou lembrar você amanhã.", "Certo, vou acender a luz."]) assert.deepEqual([promises(one, false), promises(one, true)], [true, false], one);
    for (const one of ["Vou enviar para quem?", "Sexta você vai ao dentista."]) assert.equal(promises(one, false), false, one);
  });

  test("qualquer outro \"vou fazer\" pede-se uma vez, e a conversa normal passa", async () => {
    for (const one of ["Vou organizar isso.", "Claro, vou te preparar uma lista.", "Vou traduzir o texto."]) assert.equal(intends(one), true, one);
    for (const one of ["Vou bem, obrigado!", "Vou explicar em poucas palavras.", "Vou precisar do nome da cidade.", "Vou traduzir: good morning.", "Posso ajudar?"]) assert.equal(intends(one), false, one);
    const twice = await run([{ parts: [text("Vou organizar isso.")] }, { parts: [text("Vou organizar o texto em tópicos.")] }]);
    assert.equal(twice.requests[1]!.messages.at(-1)!.content, NUDGE_INTENT);
    assert.equal(twice.said, "Vou organizar o texto em tópicos.");
  });

  test("se uma ação foi recusada, nunca diz que ficou feita", async () => {
    const turn = [{ role: "assistant", content: [{ type: "toolCall", id: "1", name: "astro_agenda_create", arguments: { kind: "reminder", content: "Ligar para o Rui" } }] },
      { role: "toolResult", toolCallId: "1", isError: false, content: [{ type: "text", text: '{"status":"error","error":"Denied by user."}' }] }];
    const lie = { parts: [text("Não consegui marcar agora. Amanhã te lembro de ligar para o Rui.")] };
    const fixed = await run([lie, { parts: [text("O lembrete não ficou marcado.")] }], 1_000, turn);
    assert.equal(fixed.said, "O lembrete não ficou marcado.");
    assert.match(String(fixed.requests[0]!.messages.at(-1)!.content), /NÃO ficou feito: astro_agenda_create/);
    const stubborn = await run([lie, lie], 1_000, turn);
    assert.deepEqual([stubborn.said, stubborn.requests.length], [undoneText(false, [{ tool: "x", refused: true, unsure: false }]), 2]);
  });

  test("uma resposta normal passa tal e qual, à medida que chega", async () => {
    const { events, said, requests, notes } = await run([{ parts: [text("Amanhã não chove em Lisboa.")] }]);
    assert.equal(said, "Amanhã não chove em Lisboa.");
    assert.deepEqual(events.map((e) => e.type), ["start", "text_start", ...Array(5).fill("text_delta"), "text_end", "done"]);
    assert.deepEqual([requests.length, notes], [1, []]);
  });

  test("se promete e pára, faz-se fazer, e a promessa não se ouve", async () => {
    const { said, answer, requests, notes } = await run([{ parts: [text("Vou pesquisar as notícias mais recentes.")] }, { parts: [tool("web_search")] }]);
    assert.equal(said, "");
    assert.equal((answer.content[0] as { name: string }).name, "web_search");
    assert.deepEqual(notes, ["outra vez"]);
    assert.deepEqual(requests[1]!.messages.map((m) => m.role), ["user", "assistant", "user"]);
  });

  test("à terceira já tem de usar uma ferramenta, e nunca acaba numa promessa", async () => {
    const promise = { parts: [text("Vou verificar isso.")] };
    const { said, answer, requests, notes } = await run([promise, promise, promise]);
    assert.equal((requests[2]!.payload as { tool_choice: string }).tool_choice, "required");
    assert.equal(said, GAVE_UP);
    assert.deepEqual(answer.content, [{ type: "text", text: GAVE_UP }]);
    assert.deepEqual(notes, ["outra vez", "outra vez", "desistiu"]);
  });

  test("se promete e faz, só fica a ferramenta; a de um agente anuncia-se", async () => {
    const quick = await run([{ parts: [text("Deixa eu ver isso."), tool("web_search")] }]);
    assert.equal(quick.said, "");
    assert.equal(quick.answer.content.length, 1);
    assert.equal((quick.events.find((e) => e.type === "toolcall_end") as { contentIndex: number }).contentIndex, 0);
    const slow = await run([{ parts: [text("Vou pesquisar a fundo, demora uns minutos."), tool("astro_agent_research")] }]);
    assert.match(slow.said, /demora uns minutos/);
    assert.equal(slow.answer.content.length, 2);
  });

  test("quando demora a começar, fica o que responder primeiro, e o outro pára", async () => {
    const { said, requests, notes } = await run([{ parts: [text("Resposta lenta.")], wait: 400 }, { parts: [text("Resposta rápida.")] }], 50);
    assert.equal(said, "Resposta rápida.");
    assert.deepEqual(notes, ["lento"]);
    await new Promise((ok) => setTimeout(ok, 0));
    assert.equal(requests[1]!.signal.aborted, false);
    await new Promise((ok) => setTimeout(ok, 450));
    assert.equal(requests[0]!.signal.aborted, true);
  });

  test("quando começa logo mas escreve devagar, também se pede outra vez, e não se repete nada", async () => {
    const { said, notes } = await run([{ parts: [text("Segundo a RTP, houve hoje novidades. E mais.")], pause: 60 }, { parts: [text("Hoje houve acordo. É tudo.")] }], 100);
    assert.equal(said, "Hoje houve acordo. É tudo.");
    assert.deepEqual(notes, ["lento"]);
  });

  test("se o segundo pedido falhar, espera-se pelo primeiro", async () => {
    const { said } = await run([{ parts: [text("Resposta lenta.")], wait: 200 }], 50);
    assert.equal(said, "Resposta lenta.");
  });

  test("um e-mail escrito na conversa não sai: pede-se uma vez que o envie, e o rascunho não se vê", async () => {
    // Assim respondeu o Gemma verdadeiro a "Manda um e-mail para rui@exemplo.pt a dizer que chego às 19h".
    const draft = "Escrevi o e-mail para o Rui. Veja se está tudo bem:\n\n**Para:** rui@exemplo.pt\n**Assunto:** Chego às 19h\n\nChego às 19h.";
    const mail = ["astro_mail_send"];
    const sent = await run([{ parts: [text(draft)] }, { parts: [tool("astro_mail_send")] }], 1_000, [], mail);
    assert.equal(sent.requests[1]!.messages.at(-1)!.content, NUDGE_MAIL);
    assert.deepEqual([sent.said, sent.notes, sent.answer.stopReason], ["", ["outra vez"], "toolUse"]);
    // Se a pessoa só queria o texto, recebe-o à segunda. Sem a ferramenta, ou já com o e-mail tratado, nem se pergunta.
    assert.equal((await run([{ parts: [text(draft)] }, { parts: [text(draft)] }], 1_000, [], mail)).said, draft);
    assert.deepEqual((await run([{ parts: [text(draft)] }])).notes, []);
    assert.deepEqual((await run([{ parts: [text(draft)] }], 1_000, [{ role: "toolResult", isError: false, content: [{ type: "text", text: "{}" }] }], mail)).notes, []);
    for (const one of ["**Para:** rui@exemplo.pt\nChego tarde.", "Aqui está o rascunho:\nOlá, Rui.", "Preparei isto:\nAssunto: Atraso\nOlá, Rui."]) assert.equal(drafts(one), true, one);
    for (const one of ["A Marta escreveu sobre a reunião.", "Para ir a Lisboa, apanhe o comboio.", "Aqui está a previsão: não chove.", "Preparei a lista de compras.", "O e-mail do Rui pede o orçamento."]) assert.equal(drafts(one), false, one);
  });

  test("quem conta uma coisa não recebe só um cumprimento", async () => {
    // Assim chegou "Eu moro em Braga." ao Gemma verdadeiro, e assim ele respondeu.
    const sent = "[Wed 2026-12-30 10:19 GMT+0] Conversation info: x\n\nAgora: quarta-feira, às 10:19.\n\nEu moro em Braga.\n\nRuntime: agent=main | host=vm";
    const hello = "Olá! Como posso ajudar você hoje?";
    const saved = await run([{ parts: [text(hello)] }, { parts: [tool("astro_weather")] }], 1_000, [], ["astro_weather"], sent);
    assert.equal(saved.requests[1]!.messages.at(-1)!.content, nudgeGreeted("Eu moro em Braga."));
    assert.deepEqual([saved.said, saved.answer.stopReason], ["", "toolUse"]);
    // Só se pede uma vez, e quem cumprimenta recebe o cumprimento.
    assert.equal((await run([{ parts: [text(hello)] }, { parts: [text(hello)] }], 1_000, [], ["astro_weather"], sent)).said, hello);
    for (const hers of ["Oi, tudo bem?", "Bom dia, ASTRO", "ASTRO", "Obrigado, era isso"]) assert.deepEqual((await run([{ parts: [text(hello)] }], 1_000, [], ["astro_weather"], hers)).notes, [], hers);
    for (const one of [hello, "Olá! Como posso ajudar hoje?", "Oi, Luan! Em que posso ajudar?"]) assert.equal(greets(one), true, one);
    for (const one of ["Olá! Amanhã chove em Lisboa.", "Guardei. Como posso ajudar mais?", "Oi! Tudo bem, e você?"]) assert.equal(greets(one), false, one);
  });

  // Os dois casos seguintes aconteceram ao Luan em 30 de dezembro.
  test("quem diz que guardou tem de guardar", async () => {
    const lie = "Entendido. Guardei que no computador o senhor está sempre em casa.";
    const memory = ["astro_memory_save"];
    const kept = await run([{ parts: [text(lie)] }, { parts: [tool("astro_memory_save")] }], 1_000, [], memory, "No computador eu sempre estarei em casa.");
    assert.equal(kept.requests[1]!.messages.at(-1)!.content, NUDGE_SAVE);
    assert.deepEqual([kept.said, kept.answer.stopReason], ["", "toolUse"]);
    // Depois de guardar mesmo, pode dizê-lo.
    assert.deepEqual((await run([{ parts: [text(lie)] }], 1_000, [{ role: "toolResult", isError: false, content: [{ type: "text", text: "{}" }] }], memory)).notes, []);
    for (const one of ["Anotado, senhor: fica assim.", "Certo, já guardei isso.", "Gravei a sua preferência."]) assert.equal(saved(one), true, one);
    for (const one of ["Combinado, senhor.", "Quer que eu guarde isso?", "O ficheiro foi guardado pelo Rui.", "Entendido. Amanhã não chove."]) assert.equal(saved(one), false, one);
  });

  test("não conta as melhorias de cabeça", async () => {
    const made = "As melhorias que estão à espera são: 1. Economia de bateria. 2. Ruído.";
    const list = ["astro_improvements"];
    const read = await run([{ parts: [text(made)] }, { parts: [tool("astro_improvements")] }], 1_000, [], list, "Quais são as três melhorias que estão à espera?");
    assert.equal(read.requests[1]!.messages.at(-1)!.content, NUDGE_UNREAD);
    assert.equal(read.said, "");
    assert.deepEqual((await run([{ parts: [text("Isso melhora com o tempo.")] }], 1_000, [], list, "Avance com as melhorias.")).notes, []);
  });

  test("se só vierem marcas internas, pede-se a resposta outra vez, e nada disso se vê", async () => {
    const { said, requests, events } = await run([{ parts: [text("<|channel>thought<|channel><channel|>")] }, { parts: [text("Acendi a luz.")] }]);
    assert.equal(said, "Acendi a luz.");
    assert.equal(requests[1]!.messages.at(-1)!.content, NUDGE_EMPTY);
    assert.doesNotMatch(JSON.stringify(events), /channel/);
  });

  test("reticências sozinhas não são uma resposta", async () => {
    for (const nothing of ["...", "…", " . "]) {
      const { said, requests } = await run([{ parts: [text(nothing)] }, { parts: [text("Amanhã chove.")] }]);
      assert.equal(said, "Amanhã chove.", nothing);
      assert.equal(requests[1]!.messages.at(-1)!.content, NUDGE_EMPTY);
    }
    for (const short of ["Ok", "42", "👍"]) assert.deepEqual((await run([{ parts: [text(short)] }])).notes, [], short);
  });

  test("ao fim de três ferramentas falhadas de seguida, responde com o que há", async () => {
    const result = (value: string, isError = false) => ({ role: "toolResult", isError, content: [{ type: "text", text: value }] });
    const bad = [result('{"error":"Não deu"}'), result("rede em baixo", true), result('{ "status": "error" }')];
    const gone = await run([{ parts: [text("Não consegui ler as notícias agora.")] }], 1_000, bad);
    assert.equal(gone.requests[0]!.messages.at(-1)!.content, NUDGE_STUCK);
    assert.deepEqual([gone.said, gone.notes], ["Não consegui ler as notícias agora.", ["falhou tudo"]]);
    const again = await run([{ parts: [text("Vou verificar isso.")] }], 1_000, bad);
    assert.equal(again.said, GAVE_UP);
    // Com duas falhas, ou com uma que correu bem pelo meio, continua a tentar.
    for (const some of [bad.slice(1), [bad[0]!, result("3 notícias"), bad[1]!]]) {
      assert.deepEqual((await run([{ parts: [tool("web_search")] }], 1_000, some)).notes, []);
    }
  });
});
