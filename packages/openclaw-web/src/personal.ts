import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveStateDir } from "openclaw/plugin-sdk/state-paths";

/** Um peso por cada uma das 96 características de 12 passos, e um valor fixo, em 32 bits. */
const WEIGHTS_BYTES = (12 * 96 + 1) * 4;

interface Saved {
  readonly model: string;
  /** Em base64. */
  readonly weights: string;
  readonly names: readonly string[];
  readonly at: string;
}

function read(params: Record<string, unknown>): Saved | undefined {
  const { model, weights, names } = params;
  if (typeof model !== "string" || !/^\w{1,20}$/.test(model) || typeof weights !== "string" || weights.length > WEIGHTS_BYTES * 2) return undefined;
  const bytes = Buffer.from(weights, "base64");
  if (bytes.length !== WEIGHTS_BYTES) return undefined;
  for (let i = 0; i < WEIGHTS_BYTES; i += 4) if (!Number.isFinite(bytes.readFloatLE(i))) return undefined;
  if (!Array.isArray(names) || names.length > 20 || !names.every((name) => typeof name === "string" && name.length <= 40)) return undefined;
  return { model, weights, names, at: new Date().toISOString() };
}

/**
 * Guarda o que a página aprendeu da voz do dono, para valer em todos os aparelhos. São só números: as gravações
 * nunca chegam aqui. Vai nas cópias de segurança, com o resto do estado do OpenClaw.
 */
export function registerPersonal(api: OpenClawPluginApi): void {
  const dir = join(resolveStateDir(), "astro-web");
  const file = join(dir, "voz-do-dono.json");
  const method = (name: string, scope: "operator.read" | "operator.admin", run: (params: Record<string, unknown>) => Promise<object>) =>
    api.registerGatewayMethod(name, async ({ params, respond }) => {
      try {
        respond(true, await run(params));
      } catch (error) {
        api.logger.warn(`astro-web: ${name}: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "Não foi possível guardar ou ler o treino da voz." });
      }
    }, { scope });

  method("astro.voice.personal.get", "operator.read", async () => {
    const saved = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    return { personal: saved === undefined ? null : JSON.parse(saved) as Saved };
  });
  method("astro.voice.personal.set", "operator.admin", async (params) => {
    const personal = read(params);
    if (!personal) throw new Error("treino inválido");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // Nunca fica um ficheiro a meio.
    await writeFile(`${file}.novo`, JSON.stringify(personal), { mode: 0o600 });
    await rename(`${file}.novo`, file);
    return { personal };
  });
  method("astro.voice.personal.forget", "operator.admin", async () => {
    await rm(file, { force: true });
    return { personal: null };
  });
}
