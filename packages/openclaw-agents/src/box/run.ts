import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { basename, join } from "node:path";
import { LANGUAGES, RUN_MS, type Job, type Outcome } from "./protocol.ts";

/** O que o modelo lê de cada vez. Um programa que escreve mais do que isto está às voltas. */
const MOST_OUTPUT = 20_000;
const MOST_ERRORS = 4_000;
const STOP_AT = 2_000_000;

/** O systemd tapa algumas pastas com outras vazias ou fechadas: só conta o que se consegue ler. */
function reads(path: string): boolean {
  try { return readdirSync(path).length > 0; } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOTDIR") return false;
  }
  try { return readFileSync(path).length > 0; } catch { return false; }
}

/** Porque é que esta máquina não serve de oficina. Sem isto, uma proteção que o systemd ignorasse passava despercebida. */
export function openings(): string | undefined {
  if (process.getuid?.() === 0) return "corre como root";
  const seen = ["/etc/astro", "/var/lib/astro", "/opt/astro/runtime", "/etc/passwd", "/root", "/home", "/run/dbus", "/run/systemd/units", "/run/postgresql", "/var/lib"].find(reads);
  if (seen) return `vê ${seen}`;
  try {
    if (Object.keys(networkInterfaces()).some((name) => name !== "lo")) return "tem rede";
  } catch { /* Fechada como deve ser, nem consegue perguntar que redes há. */ }
  return undefined;
}

/** Fica com o princípio e o fim: o resultado vem quase sempre no fim. */
function short(text: string, most: number): string {
  if (text.length <= most) return text;
  return `${text.slice(0, most / 2)}\n[… ${text.length - most} letras a mais …]\n${text.slice(-most / 2)}`;
}

export function valid(job: unknown): job is Job {
  const { language, code, input, files } = (job ?? {}) as Partial<Job>;
  return LANGUAGES.includes(language!) && typeof code === "string" && (input === undefined || typeof input === "string")
    && (files === undefined || Array.isArray(files) && files.every(({ name, text }) => typeof name === "string" && basename(name) === name && !name.startsWith(".") && typeof text === "string"));
}

export function runJob({ language, code, input = "", files = [] }: Job, dir: string, { python = "python3", timeMs = RUN_MS } = {}): Promise<Outcome> {
  for (const { name, text } of files) writeFileSync(join(dir, name), text);
  const program = join(dir, language === "python" ? "programa.py" : "programa.js");
  writeFileSync(program, code);
  return new Promise((ok) => {
    const child = spawn(language === "python" ? python : process.execPath, language === "python" ? ["-B", program] : ["--max-old-space-size=300", program], {
      cwd: dir, detached: true, stdio: "pipe",
      env: { PATH: "/usr/bin:/bin", HOME: dir, TMPDIR: dir, LANG: "C.UTF-8", TZ: "Europe/Lisbon", PYTHONIOENCODING: "utf-8" },
    });
    const parts = { output: [] as Buffer[], errors: [] as Buffer[] };
    let size = 0;
    let ended: "time" | "memory" | "output" | undefined;
    const stop = (why: typeof ended) => {
      ended ??= why;
      // O programa e o que ele tenha arrancado.
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* já acabou */ }
    };
    const timer = setTimeout(() => stop("time"), timeMs);
    const collect = (into: Buffer[]) => (part: Buffer) => {
      if (size > STOP_AT) return;
      into.push(part);
      if ((size += part.length) > STOP_AT) stop("output");
    };
    child.stdout.on("data", collect(parts.output));
    child.stderr.on("data", collect(parts.errors));
    // Um programa que não lê o que se lhe dá não é um erro.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    let settled = false;
    const settle = (done: boolean, problem = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop(undefined);
      const read = (chunks: Buffer[]) => Buffer.concat(chunks).toString("utf8").replaceAll(dir, ".");
      ok({ ran: true, ok: done, output: short(read(parts.output), MOST_OUTPUT), errors: short(problem || read(parts.errors), MOST_ERRORS), ...(ended && { ended }) });
    };
    child.on("error", (error) => settle(false, String(error)));
    child.on("exit", (exit, signal) => {
      // Sem outro motivo, quem mata assim é o limite de memória.
      if (signal === "SIGKILL") ended ??= "memory";
      // Um filho que ficou a correr pode segurar a saída aberta.
      const last = setTimeout(() => settle(exit === 0 && !ended), 500);
      child.on("close", () => { clearTimeout(last); settle(exit === 0 && !ended); });
    });
  });
}
