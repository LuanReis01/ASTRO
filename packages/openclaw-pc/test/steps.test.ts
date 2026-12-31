import assert from "node:assert/strict";
import { test } from "node:test";
import { lastDone, undoAll } from "@astro/policy";
import { PcOff } from "../src/hub.ts";
import { createSteps } from "../src/steps.ts";

type Reply = (action: string, params: Readonly<Record<string, unknown>>) => unknown;
function pc(reply: Reply = () => ({})) {
  const asked: Array<readonly [string, Readonly<Record<string, unknown>>]> = [];
  const steps = createSteps({
    name: "PC",
    call: async (action, params) => {
      asked.push([action, params]);
      return action === "status" ? { apps: ["Word", "Steam (beta)", "Discord"], sites: ["YouTube"], folders: ["Documentos"] } : reply(action, params);
    },
  }, 5);
  return { asked, steps };
}
const none = new Set<string>();

test("ao guardar, os nomes ficam como estão na lista do PC", async () => {
  const { steps } = pc();
  assert.deepEqual(await steps.check([
    { do: "pc", action: "open", target: "steam" }, { do: "pc", action: "open", target: "youtube" },
    { do: "pc", action: "window", target: "word", place: "left" }, { do: "pc", action: "sound", volume: 20 },
  ]), [
    { do: "pc", action: "open", target: "Steam (beta)" }, { do: "pc", action: "open", target: "YouTube" },
    { do: "pc", action: "window", target: "Word", place: "left" }, { do: "pc", action: "sound", volume: 20 },
  ]);
});

test("não guarda o que o PC não conhece, nem o que pede autorização de cada vez", async () => {
  const { steps } = pc();
  for (const [bad, why] of [
    [{ action: "open", target: "Photoshop" }, /não há "Photoshop"/], [{ action: "close", target: "YouTube" }, /não há/], [{ action: "open", target: "Documentos/a.txt" }, /não há/],
    [{ action: "shutdown" }, /o passo pc é/], [{ action: "write", path: "Documentos/a.txt", content: "x" }, /o passo pc é/], [{ action: "run", target: "Limpar" }, /o passo pc é/],
    [{ action: "window", place: "left" }, /precisa de target/], [{ action: "sound", volume: 300 }, /0 a 100/], [{ action: "lock", text: "x" }, /não usa text/],
  ] as const) await assert.rejects(steps.check([{ do: "pc", ...bad }]), why, JSON.stringify(bad));
  const off = createSteps({ name: "PC", call: async () => { throw new PcOff("desligado"); } });
  await assert.rejects(off.check([{ do: "pc", action: "open", target: "Word" }]), /Ligue-o para guardar/);
});

test("espera pela janela de uma aplicação que a rotina abriu, e não espera pelas outras", async () => {
  let tries = 0;
  const { asked, steps } = pc(() => { if (++tries < 3) throw new Error("Word não está aberto."); return { window: "Word", undo: "1" }; });
  await assert.rejects(steps.run({ do: "pc", action: "window", target: "Word", place: "left" }, none), /não está aberto/);
  assert.equal(asked.length, 1);
  await steps.run({ do: "pc", action: "window", target: "Word", place: "left" }, new Set(["Word"]));
  assert.equal(asked.length, 3);
});

test("o que uma rotina pedida agora mudou no PC desfaz-se, e o de uma à hora marcada não", async () => {
  const { asked, steps } = pc(() => ({ volume: 20, before: 60 }));
  await steps.run({ do: "pc", action: "sound", volume: 20 }, none);
  assert.equal(lastDone().length, 0);
  await steps.run({ do: "pc", action: "sound", volume: 20 }, none, "pedida");
  assert.deepEqual((await undoAll(lastDone())).undone, ["mudar o volume do PC"]);
  assert.deepEqual(asked.at(-1), ["sound", { volume: 60 }]);
});

test("fechar uma aplicação que ficou a perguntar se é para salvar conta como falha", async () => {
  const { steps } = pc(() => ({ app: "Word", closed: false }));
  await assert.rejects(steps.run({ do: "pc", action: "close", target: "Word" }, none), /salvar/);
});
