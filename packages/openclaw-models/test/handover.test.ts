import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Handover } from "../src/handover.ts";

const NOTE = "API Error: You've hit your session limit";
const says = (role: string, content: string) => ({ role, content, stopReason: content === NOTE ? "error" : "stop" });
const request = { messages: [says("user", "Agora: terça.\n\nQuanto sobra?"), says("assistant", NOTE), says("user", "OpenClaw runtime context: x")] };

describe("passar ao gratuito uma pergunta que o Pro recusou", () => {
  test("o gratuito recebe a pergunta sem o aviso de falha", () => {
    const handover = new Handover();
    handover.asked("r", "s", "Quanto sobra?");
    handover.ended("r", false);
    assert.deepEqual(handover.clean(request).messages.map(({ role }) => role), ["user", "user"]);
  });
  test("se o Claude já tinha usado uma ferramenta, o aviso fica", () => {
    const handover = new Handover();
    handover.asked("r", "s", "Quanto sobra?");
    handover.acted("s");
    handover.ended("r", false);
    assert.equal(handover.clean(request), request);
  });
  test("não mexe nos avisos de outras perguntas", () => {
    const handover = new Handover();
    handover.asked("r", "s", "Quanto sobra?");
    handover.ended("r", false);
    const mixed = { messages: [says("user", "Manda o e-mail"), says("assistant", NOTE), ...request.messages, says("user", "E agora?"), says("assistant", NOTE)] };
    assert.deepEqual(handover.clean(mixed).messages.map(({ content }) => content === NOTE), [false, true, false, false, false, true]);
  });
  test("só conta como recusa quando outro modelo começa na mesma volta", () => {
    const handover = new Handover();
    handover.asked("r", "s", "Quanto sobra?");
    assert.equal(handover.moved("r"), false);
    assert.equal(handover.ended("r", false), undefined);
    assert.equal(handover.moved("outra"), false);
    assert.equal(handover.moved("r"), true);
    assert.equal(handover.ended("r", true), undefined);
  });
  test("com o Haiku a seguir, a recusa vê-se no fim da segunda tentativa", () => {
    const handover = new Handover();
    handover.asked("r", "s", "Quanto sobra?");
    handover.ended("r", false);
    assert.equal(handover.ended("r", true), "refused");
  });
  test("uma resposta do Pro conta como resposta", () => {
    const handover = new Handover();
    handover.asked("r", "s", "Quanto sobra?");
    assert.equal(handover.ended("r", true), "answered");
    assert.equal(handover.ended("r", true), undefined);
  });
});
