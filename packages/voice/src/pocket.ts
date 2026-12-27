import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** O mesmo caminho a partir de src/ e de dist/. */
const VOICES_DIR = fileURLToPath(new URL("../vozes/", import.meta.url));

/**
 * Diz o texto com o Pocket TTS e devolve um WAV. O programa arranca a cada fala: carregar o modelo
 * demora menos de meio segundo, e assim não ocupa memória quando o ASTRO está calado.
 */
export function pocketSpeak(dir: string, voice: string, text: string, threads: number): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const child = execFile(
      join(dir, "pocket-tts"),
      ["generate", "--quiet", "--config", join(VOICES_DIR, `${voice}.yaml`), "--voice", join(VOICES_DIR, `${voice}.safetensors`), "--text", "-", "--output-path", "-"],
      // O modelo é procurado na pasta atual.
      { cwd: dir, env: { RAYON_NUM_THREADS: String(threads) }, encoding: "buffer", maxBuffer: 100 * 1024 * 1024, timeout: 240_000 },
      (error, stdout, stderr) => {
        // A mensagem de erro do execFile não leva o texto, que segue pela entrada do programa.
        if (error) fail(new Error(`O programa da voz falhou (${error.code ?? error.signal}): ${String(stderr).trim().slice(-300)}`));
        else ok(stdout);
      },
    );
    // Se o programa acabar antes de ler o texto, o erro que conta é o da saída.
    child.stdin!.on("error", () => undefined);
    child.stdin!.end(text);
  });
}
