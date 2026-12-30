import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { decode, InputError, RATE, split } from "../src/audio.ts";
import { once as sayOnce, trimmed, type Engine } from "../src/engine.ts";
import { download, voiceId, VOICES } from "../src/models.ts";
import { ask, open } from "../src/client.ts";
import { createVoiceServer } from "../src/server.ts";

const dir = mkdtempSync(join(tmpdir(), "astro-voz-teste-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("áudio curto não é cortado", () => {
  assert.equal(split(new Float32Array(20 * RATE)).length, 1);
});

test("de uma frase curta fica só a fala, sempre com o mesmo silêncio à volta", () => {
  const said = (before: number, speech: number, after: number) => Float32Array.from({ length: (before + speech + after) * RATE },
    (_, i) => (i >= before * RATE && i < (before + speech) * RATE ? 0.3 : 0.002) * Math.sin(i / 3));
  const lengths = [said(0.2, 1, 0.3), said(2, 1, 1.5)].map((audio) => trimmed(audio)!.length / RATE);
  for (const length of lengths) assert.ok(length > 1.6 && length < 1.8, `${length} s`);
  assert.equal(trimmed(said(1, 0.2, 1)), undefined);
  assert.equal(trimmed(new Float32Array(RATE)), undefined);
});

test("áudio longo é cortado nas pausas, sem perder amostras", () => {
  const samples = new Float32Array(70 * RATE).fill(0.5);
  samples.fill(0, 22 * RATE, 22.5 * RATE);
  samples.fill(0, 45 * RATE, 45.5 * RATE);
  const parts = split(samples);
  assert.equal(parts.reduce((total, part) => total + part.length, 0), samples.length);
  const cut = parts[0]!.length / RATE;
  assert.ok(cut > 22 && cut < 22.5, `cortou aos ${cut} s`);
  assert.ok(parts.every((part) => part.length <= 30 * RATE));
});

/** Um WAV com voz e silêncio alternados, em segundos. */
function spoken(...seconds: number[]): Buffer {
  const pcm = seconds.flatMap((length, part) => Array.from({ length: length * 24_000 }, (_, i) => (part % 2 ? 0 : 8000 * Math.sin(i / 8))));
  const wav = Buffer.alloc(44 + pcm.length * 2);
  pcm.forEach((value, i) => wav.writeInt16LE(Math.round(value), 44 + i * 2));
  return wav;
}
async function lengthOnce(sound: Buffer, text: string, size: number): Promise<number> {
  const parts = async function* () { for (let at = 0; at < sound.length; at += size) yield sound.subarray(at, at + size); };
  const out: Uint8Array[] = [];
  for await (const part of sayOnce(parts(), text)) out.push(part);
  const whole = Buffer.concat(out);
  assert.deepEqual(whole, sound.subarray(0, whole.length));
  return (whole.length - 44) / 48_000;
}

test("uma frase curta que o modelo repete ouve-se só uma vez, chegue o som como chegar", async () => {
  for (const size of [1001, 4096, 200_000]) {
    const length = await lengthOnce(spoken(0.7, 0.4, 0.7), "Pronto.", size);
    assert.ok(length > 0.8 && length < 1, `${length} s, aos ${size}`);
  }
});

test("uma pausa no meio da frase não a corta, e sem repetição ouve-se toda", async () => {
  assert.equal(await lengthOnce(spoken(0.2, 0.3, 0.8), "Oi! Tudo bem com você?", 4096), 1.3);
  assert.equal(await lengthOnce(spoken(0.9), "Pronto.", 4096), 0.9);
});

test("uma voz desconhecida é recusada", () => {
  assert.throws(() => voiceId("toString"), /Voz desconhecida/);
  assert.equal(voiceId(""), "astro");
});

test("os modelos vêm de versões fixas", () => {
  for (const voice of Object.values(VOICES)) {
    for (const file of voice.files) assert.match(file.url, /\/resolve\/[0-9a-f]{40}\/|\/releases\/download\/v[\d.]+\//);
  }
});

test("um modelo com conteúdo diferente do esperado não fica instalado", async () => {
  const good = Buffer.from("modelo");
  const file = { name: "a/modelo.onnx", url: "https://exemplo/x", sha256: createHash("sha256").update(good).digest("hex") };
  const get = (body: string) => async () => new Response(body);
  await assert.rejects(download(dir, [file], get("outro")), /checksum/);
  assert.equal(existsSync(join(dir, file.name)), false);
  await download(dir, [file], get("modelo"));
  assert.deepEqual(readFileSync(join(dir, file.name)), good);
  await download(dir, [file], async () => assert.fail("voltou a descarregar"));
});

test("o serviço responde, e distingue um áudio estragado de uma falha interna", async (t) => {
  const logged: string[] = [];
  let stopped = false;
  const engine: Engine = {
    voice: "cadu",
    async transcribe(audio) {
      if (audio.length === 0) throw new InputError("sem áudio");
      if (audio.length > 5) throw new Error("rebentou");
      return "Olá, João.";
    },
    async voiceprint(audio) {
      if (audio.length > 4) throw new Error("não deu");
      return audio.length > 3 ? Float32Array.of(0.5, -2) : undefined;
    },
    shortprint: async (audio) => audio.length > 2 ? Float32Array.of(1, 3) : undefined,
    speak: async (text, format) => Buffer.from(`${format}:${text}`),
    async *stream(text, signal) {
      yield Buffer.from("começo ");
      await setTimeout(text === "longo" ? 60_000 : 1, undefined, { signal }).catch(() => { stopped = true; });
      yield Buffer.from("fim");
    },
  };
  const server = createVoiceServer(engine, (message) => logged.push(message));
  const path = join(dir, "voz.sock");
  await new Promise<void>((ok) => server.listen(path, ok));
  t.after(() => server.close());

  assert.equal(String(await ask(path, "/estado")), "cadu");
  assert.equal(String(await ask(path, "/transcrever", Buffer.from("abc"))), "Olá, João.");
  const heard = async (sound: string) => JSON.parse(String(await ask(path, "/transcrever?chamada&voz", Buffer.from(sound)))) as { text: string; voice?: string };
  assert.deepEqual(await heard("abc"), { text: "Olá, João." }, "falou pouco para se conhecer a voz");
  const { text, voice } = await heard("abcd");
  assert.deepEqual([text, new Float32Array(Uint8Array.from(Buffer.from(voice!, "base64")).buffer)], ["Olá, João.", Float32Array.of(0.5, -2)]);
  assert.deepEqual(await heard("abcde"), { text: "Olá, João." }, "sem se conhecer a voz, percebe-se na mesma");
  assert.deepEqual(logged.splice(0), ["comparar vozes: não deu"]);
  assert.deepEqual(new Float32Array(Uint8Array.from(await ask(path, "/voz", Buffer.from("abc"))).buffer), Float32Array.of(1, 3));
  assert.equal((await ask(path, "/voz", Buffer.from("a"))).length, 0, "uma fala curta demais não tem voz");
  assert.equal(String(await ask(path, "/falar?formato=ogg", Buffer.from("Não é"))), "ogg:Não é");
  assert.equal(String(await ask(path, "/falar?formato=corrente", Buffer.from("curto"))), "começo fim");
  const long = await open(path, "/falar?formato=corrente", Buffer.from("longo"));
  assert.equal(String((await once(long, "data"))[0]), "começo ", "o som chega antes de estar tudo dito");
  long.on("error", () => undefined).destroy();
  for (let i = 0; !stopped && i < 100; i++) await setTimeout(20);
  assert.ok(stopped, "quando deixam de ouvir, a voz para");
  await assert.rejects(ask(path, "/transcrever?formato=corrente", Buffer.from("x")), /Formato desconhecido/);
  await assert.rejects(ask(path, "/falar?formato=exe", Buffer.from("x")), /Formato desconhecido/);
  await assert.rejects(ask(path, "/transcrever", Buffer.alloc(0)), /sem áudio/);
  assert.deepEqual(logged, []);
  await assert.rejects(ask(path, "/transcrever", Buffer.from("segredo")), /A voz falhou/);
  assert.deepEqual(logged, ["/transcrever: rebentou"]);
  await assert.rejects(ask(path, "/transcrever", Buffer.alloc(26 * 1024 * 1024)), /demasiado grande|não responde/);
});

test("o WAV da página lê-se sem abrir o ffmpeg, e os outros sons continuam a passar por ele", async () => {
  const wav = (rate: number) => {
    const file = Buffer.alloc(44 + 8);
    file.write("RIFF", 0);
    file.writeUInt32LE(44, 4);
    file.write("WAVEfmt ", 8);
    [16, 1 | 1 << 16, rate, rate * 2, 2 | 16 << 16].forEach((value, i) => file.writeUInt32LE(value, 16 + i * 4));
    file.write("data", 36);
    file.writeUInt32LE(8, 40);
    [0, 16_384, -32_768, 8_192].forEach((value, i) => file.writeInt16LE(value, 44 + i * 2));
    return file;
  };
  const { PATH } = process.env;
  process.env["PATH"] = "/nao-existe";
  try {
    assert.deepEqual(await decode(wav(RATE)), Float32Array.of(0, 0.5, -1, 0.25));
    await assert.rejects(decode(wav(48_000)), /Falta o programa ffmpeg/);
  } finally {
    process.env["PATH"] = PATH;
  }
});

test("quando a pessoa continua a falar, a gravação de há pouco deixa de se transcrever", async (t) => {
  const { promise: left, resolve: leave } = Promise.withResolvers<void>();
  const engine: Engine = {
    voice: "faber",
    transcribe: (_audio, _called, signal) => new Promise((_ok, fail) => signal!.addEventListener("abort", () => { leave(); fail(signal!.reason); })),
    voiceprint: async () => undefined,
    shortprint: async () => undefined,
    speak: async () => Buffer.alloc(0),
    async *stream() {},
  };
  const logged: string[] = [];
  const server = createVoiceServer(engine, (message) => logged.push(message));
  t.after(() => server.close());
  const socket = join(dir, "partes.sock");
  await once(server.listen(socket), "listening");
  const replaced = new AbortController();
  const answer = ask(socket, "/transcrever?chamada", Buffer.from("som"), replaced.signal);
  await setTimeout(50);
  replaced.abort();
  await assert.rejects(answer);
  await left;
  assert.deepEqual(logged, []);
});
