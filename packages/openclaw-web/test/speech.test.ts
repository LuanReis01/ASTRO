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
    if (req.url!.startsWith("/transcrever")) return void res.end("O que se ouviu.");
    res.on("close", () => { if (!res.writableEnded) stopped++; });
    if (text === "Falha.") return void res.writeHead(500).end("avariado");
    res.write("som");
    if (text !== "Sem fim.") res.end();
  });
});

const methods = new Map<string, (call: { params: object; respond: (ok: boolean, answer?: unknown) => void }) => void>();
const hooks = new Map<string, (event: object, context: object) => { prependContext?: string } | undefined>();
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
    on: (name: string, hook: never) => hooks.set(name, hook),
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

test("numa continuação, o modelo sabe o que as ferramentas já fizeram, e nunca dá por feito o que só prometeu", async () => {
  const call = (name: string, params: object) => new Promise<void>((ok) => methods.get(name)!({ params, respond: (good) => { assert.ok(good); ok(); } }));
  const hear = (sendId: string) => call("astro.voice.hear", { audio: "AAAA", sendId });
  const tool = (runId: string, toolCallId: string, toolName: string, params: object) => hooks.get("before_tool_call")!({ toolName, params, toolCallId, runId }, {});
  const ended = (runId: string, toolCallId: string, rest: object) => hooks.get("after_tool_call")!({ toolCallId, runId, ...rest }, {});
  const note = (runId: string) => hooks.get("before_prompt_build")!({}, { runId })!.prependContext!;

  await hear("a");
  assert.doesNotMatch(note("a"), /Antes disse/);
  await hear("b");
  await call("astro.voice.before", { sendId: "b", text: "Guarda este endereço.", after: "a" });
  assert.match(note("b"), /Antes disse: "Guarda este endereço\."[^]*Ainda NÃO fez nada/);
  tool("a", "0", "astro_tasks", { title: "chegou tarde" });
  assert.match(note("b"), /não se sabe se ficou feito: \["astro_tasks /, "a parte cortada ainda chamou uma ferramenta");
  ended("a", "0", { error: "cancelada" });

  tool("b", "1", "astro_memory_save", { content: "o endereço" });
  tool("b", "2", "astro_home_control", { action: "on" });
  tool("b", "3", "astro_mail_send", { subject: "Olá" });
  ended("b", "1", { result: { content: [{ type: "text", text: "{\"saved\":true}" }] } });
  ended("b", "2", { result: { content: [{ type: "text", text: "{\"error\":\"a luz não responde\"}" }] } });
  await hear("c");
  await call("astro.voice.before", { sendId: "c", text: "Guarda este endereço. É o meu.", after: "b" });
  const said = note("c");
  assert.doesNotMatch(said, /Ainda NÃO fez nada/);
  assert.match(said, /Ficou feito[^[]*\["astro_memory_save /);
  assert.match(said, /Falhou: [^\]]*"astro_home_control /);
  assert.match(said, /não se sabe se ficou feito: \["astro_mail_send /);
  // Acabou já depois da pausa: conta na mesma, também para quem continuar outra vez.
  ended("b", "3", { result: { content: [] } });
  assert.doesNotMatch(note("c"), /não se sabe/);
  await hear("d");
  await call("astro.voice.before", { sendId: "d", text: "Tudo.", after: "c" });
  assert.match(note("d"), /Ficou feito[^]*astro_mail_send/);
});
