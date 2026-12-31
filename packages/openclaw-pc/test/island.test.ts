import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Island, readShown } from "../src/island.ts";

const never = new AbortController().signal;

describe("a ilha no topo do ecrã", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-ilha-"));
  const file = join(dir, "ilha.json");
  after(() => rmSync(dir, { recursive: true, force: true }));

  test("só aceita os estados que conhece, e limpa e corta o texto", () => {
    assert.deepEqual(readShown({ mode: "speaking", text: " Olá,\n\u202Esenhor\u0007. " }), { mode: "speaking", text: "Olá, senhor ." });
    assert.equal(readShown({ mode: "speaking", text: "á".repeat(500) })!.text.length, 300);
    assert.deepEqual(readShown({ mode: "", text: "não devia" }), { mode: "", text: "" });
    for (const bad of [{ mode: "outro", text: "" }, { mode: "hearing" }, { text: "x" }, {}]) assert.equal(readShown(bad), undefined);
  });

  test("responde logo ao que o PC não tem, e depois espera pela mudança", async () => {
    const island = new Island(file, 200);
    const first = await island.next(undefined, never);
    assert.equal(first.mode, "");
    const waiting = island.next(first.v, never);
    island.show({ mode: "", text: "" });
    island.show({ mode: "hearing", text: "Ouvindo…" });
    const second = await waiting;
    assert.deepEqual([second.mode, second.text], ["hearing", "Ouvindo…"]);
    assert.notEqual(second.v, first.v);
    // Nada mudou: ao fim do prazo, volta o mesmo.
    assert.deepEqual(await island.next(second.v, never), second);
    // Um pedido novo solta o que ficou pendurado.
    const [old, fresh] = [island.next(second.v, never), island.next(second.v, never)];
    assert.deepEqual(await old, second);
    island.show({ mode: "", text: "" });
    assert.equal((await fresh).mode, "");
    // Depois de o ASTRO reiniciar, o que o PC tem já não conta.
    assert.notEqual(new Island(file).view.v, island.view.v);
  });

  test("desligada não mostra nada, também depois de reiniciar, e o texto nunca vai para o disco", async () => {
    const island = new Island(file, 200);
    island.show({ mode: "speaking", text: "segredo" });
    island.set(false);
    assert.equal(island.view.mode, "");
    island.show({ mode: "speaking", text: "segredo" });
    assert.equal(island.view.mode, "");
    assert.equal(readFileSync(file, "utf8"), '{"on":false}');
    assert.equal(new Island(file).on, false);
    island.set(true);
    island.show({ mode: "speaking", text: "Pronto." });
    assert.equal(island.view.text, "Pronto.");
  });

  test("se a página se fechar a meio, a ilha desaparece sozinha", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const island = new Island(file);
    island.show({ mode: "thinking", text: "Pensando…" });
    t.mock.timers.tick(60_000);
    island.show({ mode: "thinking", text: "Pensando…" });
    t.mock.timers.tick(60_000);
    assert.equal(island.view.mode, "thinking");
    t.mock.timers.tick(20_000);
    assert.equal(island.view.mode, "");
  });
});
