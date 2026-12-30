import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readingOf } from "./usage.ts";

/** Reconhece-se nos testes. Curto, porque só interessa o que o Claude Code diz do plano. */
const ASK = "Leitura do plano. Responda só: ok";
const LONGEST_MS = 60_000;
/** Mudavam a conta, e o plano a ler é o da pessoa. O OpenClaw também as tira ao chamar o Claude Code. */
const OTHERS = /^(?:ANTHROPIC_|CLAUDE_)/;

/** Pergunta ao Claude Code, com a sessão da pessoa e o modelo mais leve, quanto do plano está usado. */
export async function readPlan(model: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !OTHERS.test(name)));
  const asked = promisify(execFile)("claude", [
    "-p", ASK, "--model", model, "--system-prompt", ASK, "--output-format", "stream-json", "--verbose", "--tools", "",
    "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--disable-slash-commands",
  ], { env, cwd: "/", timeout: LONGEST_MS, maxBuffer: 5_000_000 });
  asked.child.stdin?.end();
  // Com o plano esgotado acaba em erro, e mesmo assim diz quanto falta.
  const { stdout } = await asked.catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }));
  return readingOf(stdout, Date.now());
}
