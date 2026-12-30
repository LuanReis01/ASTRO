import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { InputError, isFormat, type Format } from "./audio.ts";
import type { Engine } from "./engine.ts";
import { setImmediate } from "node:timers/promises";

/** O OpenClaw aceita ficheiros até 20 MB. */
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PENDING = 8;
const TYPES: Readonly<Record<Format, string>> = { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg" };

/** Serviço local: /transcrever recebe áudio e devolve texto, com `chamada` se deve começar pelo nome do ASTRO, e com `voz` devolve em JSON o texto e como é a voz de quem falou; /voz recebe uma frase curta e devolve só como é a voz, em números, ou nada se não chegar; /falar recebe texto e devolve áudio, inteiro ou, com `formato=corrente`, à medida que é dito. */
export function createVoiceServer(engine: Engine, log: (message: string) => void = console.error): Server {
  let pending = 0;
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://voz");
    const reply = (status: number, type: string, body: string | Buffer) =>
      res.writeHead(status, { "content-type": type }).end(body);
    const text = (status: number, body: string) => reply(status, "text/plain; charset=utf-8", body);

    if (req.method === "GET" && url.pathname === "/estado") return text(200, engine.voice);
    const format = url.searchParams.get("formato") ?? "mp3";
    if (req.method !== "POST" || !["/transcrever", "/voz", "/falar"].includes(url.pathname)) return text(404, "Pedido desconhecido.");
    const live = format === "corrente" && url.pathname === "/falar";
    if (!live && !isFormat(format)) return text(400, `Formato desconhecido: ${format}`);
    if (pending >= MAX_PENDING) return text(503, "Há demasiados pedidos de voz à espera.");

    pending++;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_BYTES) {
          res.setHeader("connection", "close");
          return text(413, "O ficheiro é demasiado grande.");
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const gone = new AbortController();
      res.once("close", () => gone.abort());
      if (url.pathname === "/transcrever") {
        const words = engine.transcribe(body, url.searchParams.has("chamada"), gone.signal);
        if (!url.searchParams.has("voz")) return text(200, await words);
        // A transcrição começa primeiro, noutro processador.
        const print = setImmediate().then(() => gone.signal.aborted ? undefined : engine.voiceprint(body)).catch((error: unknown) => {
          log(`comparar vozes: ${error instanceof Error ? error.message : String(error)}`);
          return undefined;
        });
        const [heard, voice] = await Promise.all([words, print]);
        reply(200, "application/json", JSON.stringify({ text: heard, voice: voice && Buffer.from(voice.buffer, voice.byteOffset, voice.byteLength).toString("base64") }));
      }
      else if (url.pathname === "/voz") {
        const voice = await engine.shortprint(body);
        reply(200, "application/octet-stream", voice ? Buffer.from(voice.buffer, voice.byteOffset, voice.byteLength) : "");
      }
      else if (live) {
        for await (const part of engine.stream(body.toString("utf8"), gone.signal)) {
          if (res.destroyed) break;
          if (!res.headersSent) res.writeHead(200, { "content-type": TYPES.wav });
          if (!res.write(part)) await Promise.race([once(res, "drain"), once(res, "close")]);
        }
        res.end();
      } else reply(200, TYPES[format as Format], await engine.speak(body.toString("utf8"), format as Format));
    } catch (error) {
      if (error instanceof InputError) return text(422, error.message);
      // Quem pediu já se calou ou fechou a página.
      if (res.destroyed) return;
      // O registo não leva o que foi dito.
      log(`${url.pathname}: ${error instanceof Error ? error.message : String(error)}`);
      if (res.headersSent) res.destroy();
      else text(500, "A voz falhou. O motivo está no registo do serviço.");
    } finally {
      pending--;
    }
  });
}
