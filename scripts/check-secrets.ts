// Procura segredos em todo o histórico do Git. Mostra só o tipo, nunca o valor.
import { execFileSync } from "node:child_process";

const PATTERNS: Readonly<Record<string, RegExp>> = {
  "chave privada": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "token GitHub": /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/,
  "chave de modelo": /\bsk-[A-Za-z0-9_-]{24,}/,
  "chave Tailscale": /\btskey-[a-z]+-[A-Za-z0-9-]{16,}/,
  "chave AWS": /\bAKIA[0-9A-Z]{16}\b/,
  "chave Google": /\bAIza[0-9A-Za-z_-]{35}\b/,
  "segredo do acesso ao Google": /\bGOCSPX-[0-9A-Za-z_-]{20,}/,
  "acesso ao Google": /\b1\/\/0[0-9A-Za-z_-]{40,}/,
  "chave das cópias": /\bAGE-SECRET-KEY-1[0-9A-Z]{50,}/,
};

const history = execFileSync("git", ["log", "--all", "-p", "--no-color", "--format=commit %H"], {
  encoding: "utf8",
  maxBuffer: 1024 * 1024 * 512,
});
const found = Object.entries(PATTERNS).filter(([, re]) => re.test(history)).map(([name]) => name);
if (found.length > 0) {
  console.error(`Possíveis segredos no histórico: ${found.join(", ")}`);
  process.exit(1);
}
console.log("Sem segredos conhecidos no histórico.");
