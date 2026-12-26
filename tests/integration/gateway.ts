import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(import.meta.dirname, "../..");
const ENTRY = resolve(dirname(fileURLToPath(import.meta.resolve("openclaw"))), "..", "openclaw.mjs");

const freePort = () =>
  new Promise<number>((ok, fail) => {
    const server = createServer().once("error", fail).listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => ok(port));
    });
  });

export interface Reply {
  readonly status: number;
  readonly body: string;
}

export interface Gateway {
  readonly dataDir: string;
  readonly port: number;
  readonly log: () => string;
  invoke(tool: string, args?: Record<string, unknown>, token?: string): Promise<Reply>;
  stop(): Promise<void>;
}

/** Arranca o OpenClaw real com a configuração do repositório, mudando só caminhos e porta. */
export async function startGateway(options: { plugin: boolean; extraAllow?: string[] }): Promise<Gateway> {
  const home = mkdtempSync(join(tmpdir(), "astro-gw-"));
  const dataDir = join(home, "policy");
  const pluginDir = join(home, "plugin");
  mkdirSync(join(pluginDir, "dist"), { recursive: true });
  for (const file of ["package.json", "openclaw.plugin.json", "dist/index.js"]) {
    cpSync(join(ROOT, "packages/openclaw-plugin", file), join(pluginDir, file));
  }

  let config = readFileSync(join(ROOT, "infra/openclaw/openclaw.json5"), "utf8")
    .replace("/opt/astro/packages/openclaw-plugin", pluginDir)
    .replace("/var/lib/astro/policy", dataDir)
    .replace('"astro-policy": { enabled: true', `"astro-policy": { enabled: ${options.plugin}`);
  for (const tool of options.extraAllow ?? []) config = config.replace("allow: [", `allow: ["${tool}",`);
  const configPath = join(home, "openclaw.json");
  writeFileSync(configPath, config, { mode: 0o600 });

  const token = randomBytes(24).toString("hex");
  const port = await freePort();
  let output = "";
  const child: ChildProcess = spawn(process.execPath, [ENTRY, "gateway", "--port", String(port)], {
    env: {
      PATH: process.env["PATH"],
      HOME: home,
      OPENCLAW_STATE_DIR: join(home, "state"),
      OPENCLAW_CONFIG_PATH: configPath,
      OPENCLAW_GATEWAY_TOKEN: token,
      OPENCLAW_DISABLE_BONJOUR: "1",
      OPENCLAW_SKIP_CHANNELS: "1",
      OPENCLAW_NO_RESPAWN: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d) => (output += d));
  child.stderr?.on("data", (d) => (output += d));
  const exited = new Promise<void>((ok) => child.once("exit", () => ok()));

  const gateway: Gateway = {
    dataDir,
    port,
    log: () => output,
    async invoke(tool, args = {}, auth = token) {
      const res = await fetch(`http://127.0.0.1:${port}/tools/invoke`, {
        method: "POST",
        headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
        body: JSON.stringify({ tool, args }),
        signal: AbortSignal.timeout(20_000),
      });
      return { status: res.status, body: await res.text() };
    },
    async stop() {
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
      await exited;
      clearTimeout(timer);
      rmSync(home, { recursive: true, force: true });
    },
  };

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      // 503 quer dizer que as políticas de ferramentas ainda estão a arrancar.
      if ((await gateway.invoke("sessions_list")).status !== 503) return gateway;
    } catch {
      // O servidor ainda não aceita ligações.
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  await gateway.stop();
  throw new Error(`O Gateway não arrancou:\n${output.slice(-3000)}`);
}
