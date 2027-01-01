import { spawn, type ChildProcess } from "node:child_process";
import { request, type IncomingMessage } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PYTHON } from "./models.ts";

/** O mesmo caminho a partir de src/ e de dist/. */
const HERE = fileURLToPath(new URL("../", import.meta.url));
const START_MS = 60_000;

/**
 * O Pokka, sempre carregado. Entrega o som à medida que o cria, por isso a voz começa antes de
 * a frase estar pronta. Só escuta na própria máquina e, na VM, numa rede que só este serviço vê.
 */
export class Pokka {
  readonly #dir: string;
  readonly #voice: string;
  readonly #threads: number;
  #port: Promise<number> | undefined;

  /** `dir` é a pasta do modelo e `voice` o nome da voz em vozes/. */
  constructor(dir: string, voice: string, threads: number) {
    this.#dir = dir;
    this.#voice = voice;
    this.#threads = threads;
  }

  /** Arranca o programa, se não estiver já a correr. */
  #ready(): Promise<number> {
    return (this.#port ??= new Promise<number>((ok, fail) => {
      const child: ChildProcess = spawn(
        PYTHON,
        // O -I ignora programas e variáveis de quem o chama.
        ["-I", join(HERE, "pokka.py"), join(this.#dir, "programas"), this.#dir, join(HERE, "vozes", `${this.#voice}.npy`)],
        { env: { RAYON_NUM_THREADS: String(this.#threads) }, stdio: ["ignore", "pipe", "pipe"] },
      );
      let said = "";
      const timer = setTimeout(() => child.kill("SIGKILL"), START_MS);
      const read = (part: string) => {
        said = (said + part).slice(-2000);
        const port = /running on http:\/\/[^\s:]+:(\d+)/.exec(said)?.[1];
        if (!port) return;
        clearTimeout(timer);
        ok(Number(port));
      };
      child.stdout!.setEncoding("utf8").on("data", read);
      child.stderr!.setEncoding("utf8").on("data", read);
      const ended = (why: string) => {
        clearTimeout(timer);
        // A fala seguinte volta a arrancá-lo.
        this.#port = undefined;
        process.off("exit", stop);
        fail(new Error(`O programa da voz falhou (${why}): ${said.trim().slice(-300)}`));
      };
      const stop = () => child.kill();
      process.once("exit", stop);
      child.once("error", (error) => ended(error.message));
      child.once("exit", (code, signal) => ended(String(code ?? signal)));
      // Não segura o serviço aberto quando ele acaba.
      child.unref();
      for (const pipe of [child.stdout, child.stderr]) (pipe as unknown as { unref(): void }).unref();
    }));
  }

  /** Diz o texto. Devolve um WAV sem duração escrita, a chegar aos poucos. */
  async speak(text: string, signal?: AbortSignal): Promise<IncomingMessage> {
    const port = await this.#ready();
    return new Promise((ok, fail) => {
      const body = new URLSearchParams({ text }).toString();
      const req = request(
        { host: "127.0.0.1", port, path: "/tts", method: "POST", signal, headers: { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } },
        (res) => {
          if (res.statusCode === 200) return ok(res);
          res.resume();
          fail(new Error(`O programa da voz respondeu ${res.statusCode}.`));
        },
      );
      req.on("error", fail).end(body);
    });
  }
}
