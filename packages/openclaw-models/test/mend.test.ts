import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mend, unglue, visible } from "../src/mend.ts";

type Any = any;
async function through(...events: Any[]) {
  const out: Any[] = [];
  let splits = 0;
  for await (const event of mend((async function* () { yield* events; })(), () => splits++)) out.push(event);
  return { out, splits };
}
const call = (id: string, name = "astro_news") => ({ type: "toolCall", id, name, arguments: {} });
const refused = (content: Any[] = []) => ({ type: "error", reason: "error", error: { role: "assistant", content, stopReason: "error", errorMessage: "Provider returned an incomplete or malformed tool call" } });
const piece = (contentIndex: number, delta: string, content: Any[]) => ({ type: "toolcall_delta", contentIndex, delta, partial: { content } });

describe("arranjar o que a Cloudflare manda", () => {
  test("separa JSON colado, mesmo com chavetas e aspas dentro do texto", () => {
    assert.deepEqual(unglue('{"a":"}{\\""}{"b":{"c":1}} {}'), [{ a: '}{"' }, { b: { c: 1 } }, {}]);
    for (const broken of ['{"a":1}{"b"', '{"a":1}x', "", '{"a":1}}{']) assert.equal(unglue(broken), undefined, broken);
  });

  test("duas chamadas coladas voltam a ser duas, cada uma com o seu id", async () => {
    const partial = [{ type: "text", text: "Já vejo:" }, call("call_1")];
    const { out, splits } = await through(
      { type: "toolcall_start", contentIndex: 1, partial: { content: partial } },
      piece(1, '{"topic":"EUA"}', partial), piece(1, '{"topic":', partial), piece(1, '"Cuba"}', partial),
      refused([partial[0]]));
    const { message, reason } = out.at(-1);
    assert.deepEqual([splits, reason, message.stopReason, message.errorMessage], [1, "toolUse", "toolUse", undefined]);
    assert.deepEqual(message.content, [partial[0],
      { type: "toolCall", id: "call_1", name: "astro_news", arguments: { topic: "EUA" } },
      { type: "toolCall", id: "call_1_2", name: "astro_news", arguments: { topic: "Cuba" } }]);
    assert.deepEqual(out.filter((e) => e.type === "toolcall_end").map((e) => e.contentIndex), [1, 2]);
  });

  test("com outra chamada pelo meio, cada uma fica no seu lugar", async () => {
    const partial = [call("a"), call("b", "web_search")];
    const { out } = await through(piece(0, "{}{}", partial), piece(1, '{"query":"x"}', partial), refused());
    assert.deepEqual(out.at(-1).message.content.map((c: Any) => c.id), ["a", "b", "a_2"]);
  });

  test("uma chamada mesmo estragada, ou de ferramentas misturadas, continua a ser um erro", async () => {
    assert.equal((await through(piece(0, '{"a":1}{"b"', [call("a")]), refused())).out.at(-1).type, "error");
    assert.equal((await through(piece(0, "{}", [call("a")]), piece(0, "{}", [call("b", "web_search")]), refused())).out.at(-1).type, "error");
  });

  test("tira as marcas, também quando chegam aos bocados letra a letra", async () => {
    const cases: Array<[string, string]> = [
      ["<|channel>thought<|channel><channel|>", ""],
      ["<|channel>thought\npenso eu\n<channel|>\nOlá, tudo bem?", "Olá, tudo bem?"],
      ["Acendi a luz.<turn|>", "Acendi a luz."],
      ["Se a < b e b<c, então a<c", "Se a < b e b<c, então a<c"],
      ["Escreva <b>assim</b> <", "Escreva <b>assim</b> <"],
      ["Acendi.<|channel>thought sem fim", "Acendi."],
    ];
    for (const [text, expected] of cases) {
      const partial = { content: [{ type: "text", text }] };
      const { out } = await through(...[...text].map((delta) => ({ type: "text_delta", contentIndex: 0, delta, partial })),
        { type: "text_end", contentIndex: 0, content: text, partial }, { type: "done", reason: "stop", message: partial });
      assert.equal(out.filter((e) => e.type === "text_delta").map((e) => e.delta).join(""), expected, text);
      assert.equal(out.at(-2).content, expected);
      assert.equal(out.at(-1).message.content[0].text, expected);
      assert.equal(visible(text, true), expected);
    }
  });
});
