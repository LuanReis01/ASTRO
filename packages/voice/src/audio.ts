import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const RATE = 16_000;
export const MAX_SECONDS = 15 * 60;

/** Formatos de saída: MP3 para as aplicações, Ogg/Opus para mensagens de voz. */
const ENCODERS = {
  wav: ["-c:a", "pcm_s16le"],
  mp3: ["-c:a", "libmp3lame", "-b:a", "64k"],
  ogg: ["-c:a", "libopus", "-b:a", "32k"],
} as const;

export type Format = keyof typeof ENCODERS;
export const isFormat = (value: string): value is Format => Object.hasOwn(ENCODERS, value);

/** Erro causado pelo áudio ou pelo texto recebido, e não por uma falha do serviço. */
export class InputError extends Error {}

async function ffmpeg(input: Uint8Array, output: string, reading: readonly string[], writing: readonly string[]): Promise<Buffer> {
  // O M4A do iPhone guarda o índice no fim, por isso o ffmpeg precisa de um ficheiro e não de um pipe.
  const dir = await mkdtemp(join(tmpdir(), "astro-voz-"));
  try {
    await writeFile(join(dir, "entrada"), input);
    await promisify(execFile)(
      "ffmpeg",
      ["-nostdin", "-loglevel", "error", "-protocol_whitelist", "file", ...reading, "-i", join(dir, "entrada"), ...writing, join(dir, output)],
      { timeout: 60_000 },
    );
    return await readFile(join(dir, output));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** As amostras de um WAV já em mono de 16 bits a 16 kHz, como o da página: não é preciso abrir o ffmpeg. */
function ready(audio: Uint8Array): Float32Array | undefined {
  const file = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  if (file.length < 44 || file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 16) !== "WAVEfmt " || file.toString("latin1", 36, 40) !== "data") return undefined;
  if (file.readUInt32LE(16) !== 16 || file.readUInt16LE(20) !== 1 || file.readUInt16LE(22) !== 1 || file.readUInt32LE(24) !== RATE || file.readUInt16LE(34) !== 16) return undefined;
  const length = Math.min(file.readUInt32LE(40), file.length - 44) >> 1;
  return Float32Array.from({ length }, (_, i) => file.readInt16LE(44 + i * 2) / 32_768);
}

/** Lê qualquer formato de áudio e devolve amostras mono a 16 kHz. */
export async function decode(audio: Uint8Array): Promise<Float32Array> {
  const samples = ready(audio) ?? await convert(audio);
  if (samples.length > MAX_SECONDS * RATE) throw new InputError(`O áudio passa de ${MAX_SECONDS / 60} minutos.`);
  return samples;
}

async function convert(audio: Uint8Array): Promise<Float32Array> {
  let raw: Buffer;
  try {
    raw = await ffmpeg(audio, "saida.f32", [], ["-vn", "-t", String(MAX_SECONDS + 1), "-ar", String(RATE), "-ac", "1", "-f", "f32le"]);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("Falta o programa ffmpeg.");
    throw new InputError("O ficheiro não tem áudio que se consiga ler.");
  }
  return new Float32Array(new Uint8Array(raw).buffer);
}

export async function encode(samples: Float32Array, sampleRate: number, format: Format): Promise<Buffer> {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  return ffmpeg(bytes, `saida.${format}`, ["-f", "f32le", "-ar", String(sampleRate), "-ac", "1"], ENCODERS[format]);
}

/**
 * Corta áudio longo em partes de 15 a 30 segundos, no ponto mais silencioso de cada intervalo.
 * O modelo gasta muito mais memória com áudio seguido, e cortar numa pausa não parte palavras.
 */
export function split(samples: Float32Array, min = 15 * RATE, max = 30 * RATE): Float32Array[] {
  const frame = RATE / 10;
  const parts: Float32Array[] = [];
  let start = 0;
  while (samples.length - start > max) {
    let cut = start + max;
    let quietest = Infinity;
    for (let at = start + min; at + frame <= start + max; at += frame) {
      let energy = 0;
      for (let i = at; i < at + frame; i++) energy += samples[i]! ** 2;
      if (energy < quietest) [quietest, cut] = [energy, at + frame / 2];
    }
    parts.push(samples.subarray(start, cut));
    start = cut;
  }
  parts.push(samples.subarray(start));
  return parts;
}
