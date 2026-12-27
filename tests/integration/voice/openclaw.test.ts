import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { ask } from "../../../packages/voice/src/server.ts";
import { startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

const CLI = resolve(import.meta.dirname, "../../../packages/voice/dist/cli.js");
const QUESTION = "Qual é a previsão do tempo para amanhã?";
const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim();

describe("voz com o OpenClaw real e os modelos reais", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-voz-"));
  const socket = join(dir, "voz.sock");
  let voice: ChildProcess;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let phone: Paired;

  before(async () => {
    voice = spawn(process.execPath, [CLI, "serve"], { env: { ...process.env, ASTRO_VOICE_SOCKET: socket }, stdio: ["ignore", "pipe", "inherit"] });
    await new Promise<void>((ok, fail) => {
      voice.stdout!.once("data", () => ok());
      voice.once("exit", (code) => fail(new Error(`O serviço de voz saiu com ${code}.`)));
    });
    model = await startFakeModel();
    gw = await startGateway({
      plugin: true,
      voiceSocket: socket,
      memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
    });
    phone = await pair(gw, { phone: true });
  });
  after(async () => {
    phone?.close();
    await gw?.stop();
    await model?.stop();
    voice?.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  const heard = async (base64: string) => words(String(await ask(socket, "/transcrever", Buffer.from(base64, "base64"))));

  test("uma mensagem de voz chega ao modelo como texto", async () => {
    const audio = await ask(socket, "/falar?formato=ogg", Buffer.from(QUESTION));
    await phone.say("voz", "", [{ type: "file", mimeType: "audio/ogg", fileName: "nota.ogg", content: audio.toString("base64") }]);
    assert.ok(words(model.lastRequest()).includes(words(QUESTION)), model.lastRequest().slice(-1500));
  });

  for (const method of ["tts.speak", "talk.speak"]) {
    test(`${method}: uma aplicação pede ao ASTRO que fale`, async () => {
      const reply = await phone.request(method, { text: "Seu computador está desligado." }) as { audioBase64: string; provider: string };
      assert.equal(reply.provider, "tts-local-cli");
      assert.equal(await heard(reply.audioBase64), "seu computador está desligado");
    });
  }
});
