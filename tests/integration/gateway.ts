import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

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
  readonly token: string;
  readonly log: () => string;
  /** Uma mensagem do utilizador ao agente, na conversa indicada. */
  say(session: string, message: string): Promise<Reply>;
  /** Corre o cliente de linha de comandos do OpenClaw contra este Gateway. */
  cli(...args: string[]): Promise<string>;
  invoke(tool: string, args?: Record<string, unknown>, token?: string): Promise<Reply>;
  stop(): Promise<void>;
}

export interface GatewayOptions {
  readonly plugin: boolean;
  readonly extraAllow?: string[];
  /** Troca a memória nativa pela do ASTRO e liga um modelo. */
  readonly memory?: { readonly databaseUrl: string; readonly modelBaseUrl: string; readonly modelDir?: string };
}

const MEMORY_TOOLS = ["astro_memory_search", "astro_memory_save", "astro_memory_correct", "astro_memory_forget"];

function withMemory(config: string, { modelBaseUrl, modelDir }: NonNullable<GatewayOptions["memory"]>, workspace: string): string {
  const provider = { baseUrl: modelBaseUrl, api: "openai-completions", apiKey: "x", models: [{ id: "falso", name: "falso", input: ["text"] }] };
  return config
    .replace('"memory_search",', MEMORY_TOOLS.map((t) => `"${t}",`).join(" "))
    .replace('"memory_get",', "")
    .replace('allow: ["astro-policy", "memory-core"],', 'allow: ["astro-policy", "astro-memory"], slots: { memory: "astro-memory" },')
    // Sem isto, o modelo só chega às ferramentas por dispatch_action, que a política recusa.
    .replace("tools: {", "tools: { toolSearch: false,")
    .replace("paths: [", `paths: ["${join(ROOT, "packages/openclaw-memory")}", `)
    .replace("entries: {", `entries: { "memory-core": { enabled: false }, "astro-memory": { enabled: true, config: ${JSON.stringify({ modelDir })}, hooks: { allowConversationAccess: true } },`)
    .replace(/^\{/m, `{
  agents: { defaults: { model: { primary: "falso/falso" }, workspace: "${workspace}", skipBootstrap: true } },
  models: { mode: "merge", providers: { falso: ${JSON.stringify(provider)} } },`)
    .replace("gateway: {", "gateway: { http: { endpoints: { chatCompletions: { enabled: true } } },");
}

/** Arranca o OpenClaw real com a configuração do repositório, mudando só caminhos e porta. */
export async function startGateway(options: GatewayOptions): Promise<Gateway> {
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
  if (options.memory) {
    const workspace = join(home, "workspace");
    cpSync(join(ROOT, "agents/astro"), workspace, { recursive: true });
    config = withMemory(config, options.memory, workspace);
  }
  const configPath = join(home, "openclaw.json");
  writeFileSync(configPath, config, { mode: 0o600 });

  const token = randomBytes(24).toString("hex");
  const port = await freePort();
  let output = "";
  const env = {
    PATH: process.env["PATH"],
    HOME: home,
    OPENCLAW_STATE_DIR: join(home, "state"),
    OPENCLAW_CONFIG_PATH: configPath,
    OPENCLAW_GATEWAY_TOKEN: token,
    OPENCLAW_GATEWAY_PORT: String(port),
    OPENCLAW_DISABLE_BONJOUR: "1",
    OPENCLAW_SKIP_CHANNELS: "1",
    OPENCLAW_NO_RESPAWN: "1",
    ...(options.memory ? { ASTRO_DATABASE_URL: options.memory.databaseUrl } : {}),
  };
  const child: ChildProcess = spawn(process.execPath, [ENTRY, "gateway", "--port", String(port)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d) => (output += d));
  child.stderr?.on("data", (d) => (output += d));
  const exited = new Promise<void>((ok) => child.once("exit", () => ok()));

  const gateway: Gateway = {
    dataDir,
    port, token,
    log: () => output,
    async say(session, message) {
      const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "x-openclaw-session-key": `agent:main:${session}`,
        },
        body: JSON.stringify({ model: "openclaw", messages: [{ role: "user", content: message }] }),
        signal: AbortSignal.timeout(60_000),
      });
      return { status: res.status, body: await res.text() };
    },
    async cli(...args) {
      const { stdout } = await promisify(execFile)(process.execPath, [ENTRY, ...args], { env, timeout: 30_000 });
      return stdout;
    },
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
