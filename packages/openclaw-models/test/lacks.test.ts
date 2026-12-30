import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { lacks, NUDGE_LACK, pursue, SUGGEST } from "../src/lacks.ts";
import type { StreamFn } from "../src/steady.ts";

type Part = { type: "text"; text: string } | { type: "toolCall"; id: string; name: string; arguments: object };
const text = (value: string): Part => ({ type: "text", text: value });
const suggest = (action = "suggest"): Part => ({ type: "toolCall", id: "s", name: SUGGEST, arguments: { action, title: "Ver a câmera" } });

function model(parts: Part[], wait = 0) {
  const asked: Array<{ messages: Array<{ content: unknown }>; tools: Array<{ name: string }> }> = [];
  const stream = (async (_model: unknown, context: never) => {
    asked.push(context);
    const message = { role: "assistant", content: parts, stopReason: parts.some(({ type }) => type === "toolCall") ? "toolUse" : "stop" };
    return {
      async *[Symbol.asyncIterator]() {
        await new Promise((ok) => setTimeout(ok, wait));
        for (const [contentIndex, part] of parts.entries()) if (part.type === "text") yield { type: "text_delta", contentIndex, delta: part.text, partial: message };
        yield { type: "done", reason: message.stopReason, message };
      },
      result: async () => message,
    };
  }) as unknown as StreamFn;
  return { stream, asked };
}

const CANNOT = "Eu não tenho como mostrar imagens, senhor.";
async function run(said: Part[], then: Part[], { before = [] as object[], tool = true, wait = 0 } = {}) {
  const [first, second] = [model(said), model(then, wait)];
  const notes: boolean[] = [];
  const out = pursue(first.stream, second.stream, (sent) => notes.push(sent), 200)({ id: "m" } as never,
    { messages: [{ role: "user", content: "Mostre-me a câmera.", timestamp: 0 }, ...before], tools: [] } as never, {}, tool ? { name: SUGGEST } as never : undefined);
  const types: string[] = [];
  for await (const event of out) types.push(event.type);
  return { asked: second.asked, notes, types, answer: await out.result() };
}

describe("um pedido que o ASTRO ainda não sabe cumprir", () => {
  test("reconhece quem diz que não sabe fazer", () => {
    for (const one of ["Eu não tenho como mostrar imagens, senhor.", "Não consigo, senhor. Ainda não tenho acesso às câmeras.", "Não tenho nenhuma ferramenta para isso.", "Ainda não sei fazer isso, senhor.", "Não consigo mostrar a câmera."]) {
      assert.equal(lacks(one), true, one);
    }
  });

  test("não confunde com uma falha, uma dúvida, uma conta por ligar ou uma recusa", () => {
    for (const one of ["Não consegui enviar o e-mail.", "Não sei qual é a capital.", "Não consigo encontrar esse contato.", "Não tenho como saber o futuro.", "Não consigo ouvir bem.",
      "Não consigo ler a agenda: a conta Google não está ligada.", "Não consigo fazer isso sem o seu PIN.", "Não faço transferências bancárias.", "A luz está acesa."]) {
      assert.equal(lacks(one), false, one);
    }
  });

  test("a resposta ouve-se e o pedido junta-se-lhe", async () => {
    const { asked, notes, types, answer } = await run([text(CANNOT)], [suggest()]);
    assert.deepEqual(types, ["text_delta", "toolcall_start", "toolcall_end", "done"]);
    assert.deepEqual(answer.content.map(({ type }) => type), ["text", "toolCall"]);
    assert.equal(answer.stopReason, "toolUse");
    assert.deepEqual(notes, [true]);
    assert.equal(asked[0]!.messages.at(-1)!.content, NUDGE_LACK);
    assert.deepEqual(asked[0]!.tools.map(({ name }) => name), [SUGGEST]);
  });

  test("se o modelo achar que não falta uma função, a resposta fica como estava", async () => {
    for (const then of [[text("ok.")], [suggest("approve")]]) {
      const { types, answer, notes } = await run([text(CANNOT)], then);
      assert.deepEqual([types, answer.content.length, notes], [["text_delta", "done"], 1, [false]]);
    }
  });

  test("não espera para sempre por essa decisão", async () => {
    const started = Date.now();
    const { answer } = await run([text(CANNOT)], [suggest()], { wait: 3_000 });
    assert.equal(answer.content.length, 1);
    assert.ok(Date.now() - started < 1_500);
  });

  test("não pergunta quando algo falhou, quando já pediu, sem a ferramenta, ou quando respondeu", async () => {
    const failed = { role: "toolResult", toolCallId: "1", toolName: "x", content: [{ type: "text", text: "Falhou" }], isError: true };
    const already = { role: "assistant", content: [suggest()] };
    for (const one of [await run([text(CANNOT)], [suggest()], { before: [failed] }), await run([text(CANNOT)], [suggest()], { before: [already] }),
      await run([text(CANNOT)], [suggest()], { tool: false }), await run([text("Está acesa.")], [suggest()])]) assert.equal(one.asked.length, 0);
  });
});
