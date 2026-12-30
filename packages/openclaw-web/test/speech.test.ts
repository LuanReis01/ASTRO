import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { registerVoice } from "../src/voice.ts";

const dir = mkdtempSync(join(tmpdir(), "astro-fala-"));
const socket = join(dir, "voz.sock");
const spoken: string[] = [];
let stopped = 0;
/** Uma fala que nunca mais acaba, para se ver se a param. */
const voice = createServer((req, res) => {
  let text = "";
  req.on("data", (part) => (text += part)).on("end", () => {
    spoken.push(text);
    res.on("close", () => { if (!res.writableEnded) stopped++; });
    if (text === "Falha.") return void res.writeHead(500).end("avariado");
    res.write("som");
    if (text !== "Sem fim.") res.end();
  });
});

const methods = new Map<string, (call: { params: object; respond: (ok: boolean, answer?: unknown) => void }) => void>();
let route: RequestListener;
const gateway = createServer((req, res) => route(req, res));
const say = (text: string) => new Promise<string>((ok) => methods.get("astro.voice.say")!({ params: { text }, respond: (_, answer) => ok((answer as { ticket: string }).ticket) }));
const listen = (ticket: string) => fetch(`http://127.0.0.1:${(gateway.address() as AddressInfo).port}/voz/${ticket}`);
const until = async (done: () => boolean) => {
  for (let i = 0; i < 400 && !done(); i++) await new Promise((ok) => setTimeout(ok, 10));
  assert.ok(done());
};

before(async () => {
  registerVoice({
    registerGatewayMethod: (name: string, method: never) => methods.set(name, method),
    registerHttpRoute: ({ handler }: { handler: RequestListener }) => { route = handler; },
    on: () => undefined,
    logger: { info: () => undefined, warn: () => undefined },
  } as unknown as OpenClawPluginApi, "/voz", socket);
  await Promise.all([once(voice.listen(socket), "listening"), once(gateway.listen(0, "127.0.0.1"), "listening")]);
});
after(() => {
  for (const server of [voice, gateway]) { server.closeAllConnections(); server.close(); }
  rmSync(dir, { recursive: true });
});
beforeEach(() => { spoken.length = 0; stopped = 0; });

test("a fala começa a criar-se com o bilhete, e só se cria uma vez", async () => {
  const ticket = await say("Bom dia.");
  await until(() => spoken.length === 1);
  assert.equal(await (await listen(ticket)).text(), "som");
  assert.deepEqual(spoken, ["Bom dia."]);
  assert.equal((await listen(ticket)).status, 404, "o bilhete só serve uma vez");
});

test("se ninguém a vem buscar, para, e quem chega tarde ainda a ouve", async () => {
  const ticket = await say("Sem fim.");
  await until(() => stopped === 1);
  const late = await listen(ticket);
  assert.equal(late.status, 200);
  assert.equal(spoken.length, 2);
  await late.body!.cancel();
  await until(() => stopped === 2);
});

test("uma avaria da voz diz-se a quem a vem buscar", async () => {
  const ticket = await say("Falha.");
  await until(() => spoken.length === 1);
  assert.equal((await listen(ticket)).status, 502);
});
