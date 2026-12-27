import { createServer, request, type Server } from "node:http";
import { InputError, isFormat, type Format } from "./audio.ts";
import type { Engine } from "./engine.ts";

/** O OpenClaw aceita ficheiros até 20 MB. */
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PENDING = 8;
const TYPES: Readonly<Record<Format, string>> = { wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg" };

/** Serviço local: /transcrever recebe áudio e devolve texto; /falar recebe texto e devolve áudio. */
export function createVoiceServer(engine: Engine, log: (message: string) => void = console.error): Server {
  let pending = 0;
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://voz");
    const reply = (status: number, type: string, body: string | Buffer) =>
      res.writeHead(status, { "content-type": type }).end(body);
    const text = (status: number, body: string) => reply(status, "text/plain; charset=utf-8", body);

    if (req.method === "GET" && url.pathname === "/estado") return text(200, engine.voice);
    const format = url.searchParams.get("formato") ?? "mp3";
    if (req.method !== "POST" || !["/transcrever", "/falar"].includes(url.pathname)) return text(404, "Pedido desconhecido.");
    if (!isFormat(format)) return text(400, `Formato desconhecido: ${format}`);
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
      if (url.pathname === "/transcrever") text(200, await engine.transcribe(body));
      else reply(200, TYPES[format], await engine.speak(body.toString("utf8"), format));
    } catch (error) {
      if (error instanceof InputError) return text(422, error.message);
      // O registo não leva o que foi dito.
      log(`${url.pathname}: ${error instanceof Error ? error.message : String(error)}`);
      if (!res.headersSent && !res.destroyed) text(500, "A voz falhou. O motivo está no registo do serviço.");
    } finally {
      pending--;
    }
  });
}

/** Faz um pedido ao serviço através do socket local. */
export function ask(socketPath: string, path: string, body?: Uint8Array): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const req = request({ socketPath, path, method: body ? "POST" : "GET" }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", fail);
      res.on("end", () => {
        const answer = Buffer.concat(chunks);
        if (res.statusCode === 200) ok(answer);
        else fail(new Error(answer.toString("utf8") || `HTTP ${res.statusCode}`));
      });
    });
    req.on("error", (error) => fail(new Error(`O serviço de voz não responde (${error.message}).`)));
    req.end(body);
  });
}
