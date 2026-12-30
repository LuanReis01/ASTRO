import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { nameOf, offerHint, offerOf, resultOf, Updates } from "../src/update.ts";

const VERSION = "0123456789ab";

describe("atualizar com um sim", () => {
  let folder: string;
  let updates: Updates;
  before(async () => { folder = await mkdtemp(join(tmpdir(), "astro-atualizar-")); updates = new Updates(folder); });
  after(() => rm(folder, { recursive: true }));

  test("sem nada pronto, ou fora da VM, não oferece nada", async () => {
    for (const one of [updates, new Updates(undefined)]) assert.deepEqual([await one.ready(), await one.untoldReady(), await one.untoldResult(), await one.fresh()], [undefined, undefined, undefined, false]);
  });

  test("oferece uma vez, e durante um dia um sim chega", async () => {
    await writeFile(join(folder, "pronta.json"), JSON.stringify({ versao: VERSION, titulo: "Ver câmeras", novidades: ["Mostro a câmera.\n\nQuando pedir.", 3, ""] }));
    const ready = (await updates.untoldReady())!;
    assert.deepEqual(ready, { version: VERSION, title: "Ver câmeras", news: ["Mostro a câmera. Quando pedir.", "3"] });
    assert.match(offerOf(ready), /Ver câmeras.*- Mostro a câmera.*cópia de segurança.*Quer que eu instale agora\?/s);
    assert.match(offerHint(ready), /action install e title "Ver câmeras \(0123456789ab\)"/);
    await updates.toldReady(ready);
    assert.equal(await updates.untoldReady(), undefined);
    assert.equal(await updates.fresh(), true);
    const old = new Date(Date.now() - 25 * 3_600_000);
    await utimes(join(folder, "avisada"), old, old);
    assert.equal(await updates.fresh(), false);
  });

  test("o pedido leva só a versão, e uma versão estranha não se aceita", async () => {
    await updates.install((await updates.ready())!);
    assert.equal(await readFile(join(folder, "pedido"), "utf8"), VERSION);
    await writeFile(join(folder, "pronta.json"), JSON.stringify({ versao: "../x", titulo: "x" }));
    assert.equal(await updates.ready(), undefined);
  });

  test("conta como correu, uma vez por tentativa", async () => {
    const write = (resultado: string, quando: number) => writeFile(join(folder, "resultado.json"), JSON.stringify({ versao: VERSION, resultado, quando }));
    await write("adiada", 1);
    const first = (await updates.untoldResult())!;
    assert.match(resultOf(first), /Nada mudou/);
    await updates.toldResult(first);
    assert.equal(await updates.untoldResult(), undefined);
    await write("falhou", 2);
    assert.match(resultOf((await updates.untoldResult())!), /voltei à versão anterior/);
    assert.equal(nameOf({ title: "a", version: "b", news: [] }), "a (b)");
  });
});
