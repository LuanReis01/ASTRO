import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveStateDir } from "openclaw/plugin-sdk/state-paths";
import { ask } from "@astro/voice/client";

/** Semelhança a partir da qual é a mesma pessoa. Medido com 269 pessoas: docs/adr/0048-eu-autorizo.md. */
const SAME = 0.47;
/** Mudar com o modelo que compara vozes: os números de um não servem para outro. */
const MODEL = "campplus-1";
const MIN_PHRASES = 5;
const MAX_PHRASES = 12;
/** Trinta segundos de som, em base64. */
const MAX_AUDIO = 30 * 32_000 * 4 / 3 + 100;

interface Saved {
  readonly model: string;
  readonly voice: readonly number[];
  readonly at: string;
}

type Voice = readonly number[];
const unit = (voice: Voice): Voice => {
  const length = Math.hypot(...voice) || 1;
  return voice.map((value) => value / length);
};
const likeness = (a: Voice, b: Voice): number => a.length === b.length ? unit(a).reduce((sum, value, i) => sum + value * unit(b)[i]!, 0) : 0;
const mean = (voices: readonly Voice[]): Voice => voices[0]!.map((_, i) => voices.reduce((sum, voice) => sum + unit(voice)[i]!, 0) / voices.length);

/** As gravações que não se parecem com as outras: ruído, outra pessoa, ou uma frase que não se ouviu bem. */
export function strangers(voices: ReadonlyArray<Voice | undefined>): number[] {
  return voices.flatMap((voice, i) => {
    const others = voices.filter((other, j): other is Voice => j !== i && other !== undefined);
    return voice && others.length && likeness(voice, mean(others)) >= SAME ? [] : [i];
  });
}

/**
 * A voz que pode autorizar pedidos. Fica só a média, em números: as gravações comparam-se e deitam-se fora.
 * Quem compara é a VM, e quem pede a comparação é a página, depois de ouvir "eu autorizo".
 */
export function registerAuthorizer(api: OpenClawPluginApi, socket: string): void {
  const dir = join(resolveStateDir(), "astro-web");
  const file = join(dir, "voz-que-autoriza.json");

  const voiceOf = async (audio: unknown): Promise<Voice | undefined> => {
    if (typeof audio !== "string" || audio.length > MAX_AUDIO) throw new Error("gravação inválida ou longa demais");
    const bytes = await ask(socket, "/voz", Buffer.from(audio, "base64"));
    if (!bytes.length || bytes.length % 4) return undefined;
    return Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(i * 4));
  };
  const read = async (): Promise<Saved | undefined> => {
    try {
      const saved = JSON.parse(await readFile(file, "utf8")) as Saved;
      return saved.model === MODEL ? saved : undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  };
  const method = (name: string, run: (params: Record<string, unknown>) => Promise<object>) =>
    api.registerGatewayMethod(name, async ({ params, respond }) => {
      try {
        respond(true, await run(params));
      } catch (error) {
        api.logger.warn(`astro-web: ${name}: ${error instanceof Error ? error.message : String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "Não foi possível comparar a voz." });
      }
    }, { scope: "operator.admin" });

  method("astro.voice.owner.get", async () => ({ known: await read() !== undefined }));

  method("astro.voice.owner.learn", async ({ audios }) => {
    if (!Array.isArray(audios) || audios.length < MIN_PHRASES || audios.length > MAX_PHRASES) throw new Error("número de gravações errado");
    const voices: Array<Voice | undefined> = [];
    for (const audio of audios) voices.push(await voiceOf(audio));
    const again = strangers(voices);
    if (again.length) return { again };
    const saved: Saved = { model: MODEL, voice: mean(voices as Voice[]), at: new Date().toISOString() };
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // Nunca fica um ficheiro a meio.
    await writeFile(`${file}.novo`, JSON.stringify(saved), { mode: 0o600 });
    await rename(`${file}.novo`, file);
    api.logger.info("astro-web: voz que autoriza gravada");
    return { again };
  });

  method("astro.voice.owner.forget", async () => {
    await rm(file, { force: true });
    api.logger.info("astro-web: voz que autoriza apagada");
    return {};
  });

  method("astro.voice.owner.check", async ({ audio }) => {
    const [saved, voice] = await Promise.all([read(), voiceOf(audio)]);
    const alike = saved && voice ? likeness(voice, saved.voice) : 0;
    // Só o número: serve para se saber se o limiar está bem posto.
    api.logger.info(`astro-web: voz de quem autorizou: ${voice ? alike.toFixed(2) : "fala curta demais"}`);
    return { his: alike >= SAME };
  });
}
