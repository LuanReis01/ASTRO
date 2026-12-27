import assert from "node:assert/strict";
import { test } from "node:test";
import { asksToLook } from "../src/asked.ts";
import { look, readPicture, withoutPicture, type Computer, type Nodes } from "../src/screen.ts";

const JPEG = "/9j/4AAQ";

test("reconhece quando a pessoa pede para olhar", () => {
  for (const yes of ["Olha para o meu ecrã", "o que está na minha tela?", "Dá uma olhada no monitor 2", "que erro é este no ECRÃ", "olha de novo", "Vê isto aqui", "espreita agora"]) {
    assert.equal(asksToLook(yes), true, yes);
  }
  for (const no of ["Olha, lembra-me do leite", "Que horas são?", "Qual é a tese do livro?", "resume este e-mail", "atela", "sim"]) {
    assert.equal(asksToLook(no), false, no);
  }
});

test("lê a imagem nas formas em que o OpenClaw a entrega, e recusa o resto", () => {
  const want = { data: JPEG, mimeType: "image/jpeg" };
  for (const answer of [{ base64: JPEG }, { payload: { base64: JPEG } }, { payloadJSON: JSON.stringify({ base64: JPEG }) }]) {
    assert.deepEqual(readPicture(answer), want);
  }
  assert.equal(readPicture({ base64: "iVBORw0KGgoAAA" }).mimeType, "image/png");
  assert.throws(() => readPicture(undefined), /sem imagem/);
  assert.throws(() => readPicture({ base64: "PHN2Zz4=" }), /não conheço/);
  assert.throws(() => readPicture({ base64: JPEG.padEnd(5_000_001, "A") }), /grande demais/);
});

test("escolhe um computador ligado que partilhe a tela, e só pede a imagem", async () => {
  const calls: Array<{ nodeId: string; command: string; params: object }> = [];
  const nodes = (list: Computer[]): Nodes => ({
    list: async () => ({ nodes: list }),
    invoke: async (call) => { calls.push(call); return { payload: { base64: JPEG } }; },
  });
  const phone = { nodeId: "a", commands: ["camera.list"] };
  const pc = { nodeId: "b", displayName: "PC do quarto", commands: ["system.run", "screen.snapshot"] };
  assert.equal((await look(nodes([phone, { ...pc, connected: false }, pc]), 2)).computer, "PC do quarto");
  assert.deepEqual(calls.map(({ nodeId, command, params }) => [nodeId, command, params]),
    [["b", "screen.snapshot", { format: "jpeg", maxWidth: 1600, quality: 75, screenIndex: 1 }]]);
  await assert.rejects(look(nodes([phone]), 1), /Nenhum computador/);
});

test("a imagem sai do que fica guardado", () => {
  const kept = withoutPicture({ role: "toolResult", content: [{ type: "text", text: "Tela 1" }, { type: "image", data: JPEG }] });
  assert.doesNotMatch(JSON.stringify(kept), /9j/);
  assert.match(JSON.stringify(kept), /Tela 1.*não fica guardada/);
});
