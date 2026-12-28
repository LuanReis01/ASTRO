import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { startGateway, type Gateway } from "./gateway.ts";

describe("OpenClaw real com o plugin ASTRO", () => {
  let gw: Gateway;
  // Abre ferramentas na configuração para provar que o plugin as trava sozinho.
  before(async () => { gw = await startGateway({ plugin: true, extraAllow: ["agents_list", "message"] }); });
  after(() => gw?.stop());

  test("nível 1 executa", async () => {
    assert.equal((await gw.invoke("sessions_list")).status, 200);
  });

  test("ferramenta não classificada é recusada, mesmo aberta na configuração", async () => {
    const reply = await gw.invoke("agents_list");
    assert.equal(reply.status, 403);
    assert.match(reply.body, /não classificada/);
  });

  test("nível 2 não executa sem alguém que aprove", async () => {
    const reply = await gw.invoke("message", { action: "send", to: "x", message: "teste" });
    assert.equal(reply.status, 403);
    assert.match(reply.body, /"requiresApproval":true/);
  });

  test("nível 3 não executa sem alguém que aprove", async () => {
    const reply = await gw.invoke("message", { action: "delete" });
    assert.equal(reply.status, 403);
    assert.match(reply.body, /"requiresApproval":true/);
  });

  test("o travão bloqueia e solta sem reiniciar", async () => {
    const brake = join(gw.dataDir, "brake");
    writeFileSync(brake, "");
    const blocked = await gw.invoke("sessions_list");
    rmSync(brake);
    assert.equal(blocked.status, 403);
    assert.match(blocked.body, /Travão/);
    assert.equal((await gw.invoke("sessions_list")).status, 200);
  });

  test("token errado é recusado", async () => {
    assert.equal((await gw.invoke("sessions_list", {}, "errado")).status, 401);
  });

  test("o registo guarda decisões e não guarda parâmetros", async () => {
    await gw.invoke("message", { action: "send", to: "x", message: "conteudo-privado" });
    const log = readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8");
    assert.match(log, /"level":2,"outcome":"confirm"/);
    assert.doesNotMatch(log, /conteudo-privado/);
  });

  test("só escuta em loopback", async (t) => {
    const external = Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === "IPv4");
    if (!external) return t.skip("sem interface externa");
    await assert.rejects(fetch(`http://${external.address}:${gw.port}/`, { signal: AbortSignal.timeout(3000) }));
  });
});
