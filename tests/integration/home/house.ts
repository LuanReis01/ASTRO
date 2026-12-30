import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const ROOT = resolve(import.meta.dirname, "../../..");
const CLI = join(ROOT, "packages/openclaw-home/dist/cli.js");
const run = promisify(execFile);
const versions = readFileSync(join(ROOT, "infra/host/versoes.env"), "utf8");
const IMAGE = /^CASA_IMAGEM=(.+)$/m.exec(versions)![1]!;

/** O Home Assistant que a VM instala, com o Smart Life e a Amazon falsos. Precisa de Docker. */
export async function startHouse() {
  const config = mkdtempSync(join(tmpdir(), "astro-casa-"));
  writeFileSync(join(config, "configuration.yaml"), readFileSync(join(ROOT, "infra/host/sistema/casa.yaml")));
  const { stdout: id } = await run("docker", [
    "run", "-d", "--user", `${process.getuid!()}:${process.getgid!()}`, "--read-only", "--tmpfs", "/tmp", "--cap-drop", "all",
    "-e", "HOME=/config", "-e", "PYTHONPATH=/falso", "-e", "PYTHONDONTWRITEBYTECODE=1",
    "-v", `${join(ROOT, "tests/casa-falsa")}:/falso:ro`, "-v", `${config}:/config`,
    "-p", "127.0.0.1::8123", "--entrypoint", "python3", IMAGE, "-m", "homeassistant", "--config", "/config",
  ], { timeout: 600_000 });
  const container = id.trim();
  const { stdout: address } = await run("docker", ["port", container, "8123/tcp"]);
  const url = `http://${address.trim()}`;
  const stop = async () => {
    await run("docker", ["rm", "-f", container]);
    rmSync(config, { recursive: true, force: true });
  };
  for (const end = Date.now() + 90_000; ;) {
    if (await fetch(`${url}/api/onboarding`).then((answer) => answer.ok, () => false)) break;
    if (Date.now() > end) {
      const { stdout, stderr } = await run("docker", ["logs", container]);
      await stop();
      throw new Error(`O Home Assistant não arrancou:\n${stdout}${stderr}`);
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }

  const env: Record<string, string> = { ASTRO_HOME_URL: url };
  /** Corre o comando da VM, com as respostas que a pessoa escreveria. */
  const cli = (args: readonly string[], typed = "") => new Promise<{ code: number | null; out: string; text: string }>((ok) => {
    const child = spawn(process.execPath, [CLI, ...args], { env: { PATH: process.env["PATH"], ...env } });
    let [out, text] = ["", ""];
    child.stdout.on("data", (data) => (out += data));
    child.stderr.on("data", (data) => (text += data));
    child.on("close", (code) => ok({ code, out, text }));
    child.stdin.end(typed);
  });
  /** O serviço que liga contas, como o systemd o arranca na VM. */
  const accounts = () => {
    const path = join(config, "contas.sock");
    const code = join(config, "codigo");
    const storage = join(config, ".storage/core.config_entries");
    // O que o systemd faz antes de arrancar o serviço.
    if (existsSync(storage)) writeFileSync(code, execFileSync(process.execPath, [CLI, "codigo", storage]));
    const child = spawn(process.execPath, [CLI, "servir"], { env: { PATH: process.env["PATH"], ...env, ASTRO_HOME_SOCKET: path, ASTRO_HOME_CODE_FILE: code }, stdio: ["ignore", "inherit", "inherit"] });
    return { path, stop: () => child.kill() };
  };
  const requests = join(config, "pedidos.jsonl");
  return {
    url, env, cli, stop, accounts,
    /** Junta aparelhos à conta do Smart Life. "cz" é uma tomada. */
    add: (...found: Array<readonly [name: string, category: string]>) => writeFileSync(join(config, "aparelhos-novos.json"), JSON.stringify(found)),
    /** O mesmo, mas o Smart Life avisa logo o Home Assistant, como faz a sério. Repetir a identificação muda o nome. */
    pair: (...found: Array<readonly [id: string, name: string, category: string]>) => writeFileSync(join(config, "aparelhos-emparelhados.json"), JSON.stringify(found)),
    /** O que chegou ao Smart Life e à Amazon falsos. */
    asked: () => (existsSync(requests) ? readFileSync(requests, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>) : []),
    forget: () => writeFileSync(requests, ""),
  };
}
