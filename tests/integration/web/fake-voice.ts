import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const RATE = 16_000;

export function wav(samples: Float32Array): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32_767), 44 + i * 2));
  return out;
}

export function readWav(file: Buffer): Float32Array {
  const pcm = file.subarray(44);
  return Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm.readInt16LE(i * 2) / 32_768);
}

/**
 * O serviço de voz, sem os modelos: devolve transcrições combinadas e fala um tom com a duração
 * combinada. Tudo o resto, do microfone do navegador ao Gateway, é real.
 */
export async function startFakeVoice() {
  const dir = mkdtempSync(join(tmpdir(), "astro-voz-"));
  const socket = join(dir, "voz.sock");
  const transcripts: Array<string | { readonly text: string; readonly voice: readonly number[] }> = [];
  const heard: Float32Array[] = [];
  const spoken: string[] = [];
  let seconds = 1;
  let always: string | undefined;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d: Buffer) => chunks.push(d)).on("end", () => {
      const body = Buffer.concat(chunks);
      if (req.url?.startsWith("/transcrever?chamada")) {
        heard.push(readWav(body));
        const next = always ?? transcripts.shift() ?? "";
        const { text, voice } = typeof next === "string" ? { text: next } : next;
        res.end(req.url.endsWith("&voz") ? JSON.stringify({ text, voice: voice && Buffer.from(Float32Array.from(voice).buffer).toString("base64") }) : text);
      } else {
        spoken.push(body.toString("utf8"));
        res.end(wav(Float32Array.from({ length: seconds * RATE }, (_, i) => 0.2 * Math.sin(i / 8))));
      }
    });
  });
  await new Promise<void>((ok) => server.listen(socket, ok));
  return {
    socket,
    /** O que vai devolver nas próximas transcrições, por ordem, e com que voz. */
    expect: (...texts: typeof transcripts) => { transcripts.push(...texts); },
    /** O que se ouve em todas as transcrições, sem gastar as combinadas, até se voltar a chamar sem nada. */
    onlyHears: (text?: string) => { always = text; },
    /** Quanto dura cada fala a partir de agora. */
    speakFor: (value: number) => { seconds = value; },
    heard, spoken,
    stop: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => { rmSync(dir, { recursive: true, force: true }); ok(); }); }),
  };
}
