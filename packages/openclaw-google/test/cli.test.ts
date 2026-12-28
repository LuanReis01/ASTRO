import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { CLIENT, startFakeGoogle } from "../../../tests/integration/fake-google.ts";

const CLI = resolve(import.meta.dirname, "../src/cli.ts");
let google: Awaited<ReturnType<typeof startFakeGoogle>>;
beforeEach(async () => { google = await startFakeGoogle(); });
afterEach(() => google.stop());

/** Faz o que a pessoa faz: abre o endereço, aceita, e cola o que ficou na barra do browser. Cada `change` responde a uma pergunta. */
async function run(action: string, env: Record<string, string>, ...changes: ((address: string) => string)[]) {
  const child = spawn(process.execPath, [CLI, action], { env: { PATH: process.env["PATH"]!, ASTRO_GOOGLE_FALSO: google.url, ...env } });
  if (!changes.length) changes = [(address) => address];
  let [out, err, answered] = ["", "", 0];
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => {
    err += d;
    const address = /^http:\S+\/auth\?\S+$/m.exec(err)?.[0];
    if (!address || answered >= changes.length || err.split("Cola aqui").length - 1 <= answered) return;
    const change = changes[answered++]!;
    const last = answered === changes.length;
    void fetch(address, { redirect: "manual" }).then((response) => {
      child.stdin.write(`${change(response.headers.get("location")!)}\n`);
      if (last) child.stdin.end();
    });
  });
  const code = await new Promise((ok) => child.once("close", ok));
  return { code, out, err };
}
const client = { ASTRO_GOOGLE_ID: CLIENT.id, ASTRO_GOOGLE_SECRET: CLIENT.secret };

test("liga a conta e só devolve as credenciais depois de o calendário e o e-mail responderem", async () => {
  const { code, out, err } = await run("ligar", client);
  assert.equal(code, 0, err);
  assert.equal(out, `ASTRO_GOOGLE_ID=${CLIENT.id}\nASTRO_GOOGLE_SECRET=${CLIENT.secret}\nASTRO_GOOGLE_TOKEN=${google.env.ASTRO_GOOGLE_TOKEN}\n`);
  assert.equal(google.asked.length, 2);
  assert.ok(!err.includes(CLIENT.secret) && !err.includes(google.env.ASTRO_GOOGLE_TOKEN), "nenhum segredo no ecrã");
});

test("volta a perguntar quando o endereço colado está errado, sem perder o ID e o segredo", async () => {
  const { code, out, err } = await run("ligar", client,
    () => "https://console.cloud.google.com/auth/clients", () => "", (address) => address.replace(/state=\w+/, "state=outro"), (address) => address);
  assert.equal(code, 0, err);
  assert.match(out, /^ASTRO_GOOGLE_TOKEN=/m);
  assert.match(err, /começa por http:\/\/127\.0\.0\.1:8765\//);
  assert.match(err, /outra tentativa/);
  assert.equal(err.split("Cola aqui").length - 1, 4);
});

test("não insiste quando a pessoa recusou no Google", async () => {
  const { code, out, err } = await run("ligar", client, () => "http://127.0.0.1:8765/?error=access_denied");
  assert.deepEqual([code, out], [1, ""]);
  assert.match(err, /não autorizou/);
});

test("recusa um endereço de outra tentativa, permissões em falta e um segredo errado", async () => {
  const other = await run("ligar", client, (address) => address.replace(/state=\w+/, "state=outro"));
  assert.match(other.err, /outra tentativa/);
  const wrong = await run("ligar", { ...client, ASTRO_GOOGLE_SECRET: "errado" });
  assert.match(wrong.err, /não reconhece/);
  google.grant("https://www.googleapis.com/auth/gmail.send");
  const partial = await run("ligar", client);
  assert.match(partial.err, /marca todas as caixas/);
  assert.deepEqual([other, wrong, partial].map(({ code, out }) => [code, out]), [[1, ""], [1, ""], [1, ""]]);
});

test("experimenta e retira o acesso", async () => {
  const { ASTRO_GOOGLE_FALSO: _, ...account } = google.env;
  assert.equal((await run("testar", account)).code, 0);
  assert.equal((await run("revogar", account)).code, 0);
  assert.ok(google.isRevoked());
  assert.match((await run("testar", account)).err, /ligar de novo/);
});
