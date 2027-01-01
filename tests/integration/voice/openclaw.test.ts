import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { ask, open } from "../../../packages/voice/src/client.ts";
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

  test("um pedido dito depressa percebe-se, quando se espera pelo nome", async () => {
    for (const file of ["depressa-1", "depressa-2"]) {
      const audio = readFileSync(join(import.meta.dirname, "som", `${file}.wav`));
      assert.equal(words(String(await ask(socket, "/transcrever?chamada", audio))), "astro que horas são", file);
    }
    const silence = Buffer.from(readFileSync(join(import.meta.dirname, "som", "depressa-1.wav")));
    silence.fill(0, 44);
    assert.equal(String(await ask(socket, "/transcrever?chamada", silence)), "");
  });

  for (const method of ["tts.speak", "talk.speak"]) {
    test(`${method}: uma aplicação pede ao ASTRO que fale`, async () => {
      const reply = await phone.request(method, { text: "Seu computador está desligado." }) as { audioBase64: string; provider: string };
      assert.equal(reply.provider, "tts-local-cli");
      assert.equal(await heard(reply.audioBase64), "seu computador está desligado");
    });
  }

  test("uma frase curta ouve-se uma só vez, e a voz acompanha a fala", async (t) => {
    const sound = async (text: string) => {
      const from = performance.now();
      const answer = await open(socket, "/falar?formato=corrente", Buffer.from(text));
      let first = 0;
      let size = -44;
      for await (const part of answer) {
        size += (part as Buffer).length;
        if (size > 0) first ||= performance.now() - from;
      }
      return { first, took: performance.now() - from, lasts: size / 48 };
    };
    for (const text of ["Pronto.", "Claro.", "Boa noite."]) {
      const { lasts } = await sound(text);
      assert.ok(lasts > 250 && lasts < 1500, `${text} demora ${Math.round(lasts)} ms`);
    }
    const { first, took, lasts } = await sound("Encontrei dois restaurantes perto de você. Prefere o mais tranquilo, ou o que tem a melhor nota?");
    t.diagnostic(`primeiro som em ${Math.round(first)} ms, ${(took / lasts).toFixed(2)} s de cálculo por segundo de som`);
    assert.ok(took < lasts, `${Math.round(took)} ms para ${Math.round(lasts)} ms de som`);
  });
});
