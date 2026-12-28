import { readFileSync, renameSync, writeFileSync } from "node:fs";

/** Lê um ficheiro JSON. Nada, se não existe. Outro erro lança, para não se tomar por vazio o que não se leu. */
export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Escreve de uma vez: uma falha a meio deixa o ficheiro anterior. */
export function writeJson(path: string, value: unknown): void {
  writeFileSync(`${path}.novo`, JSON.stringify(value), { mode: 0o600 });
  renameSync(`${path}.novo`, path);
}
