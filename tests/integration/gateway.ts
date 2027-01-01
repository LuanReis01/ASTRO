import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  /** O que a monitorização da VM escreveria. */
  readonly healthFile: string;
  readonly dataDir: string;
  readonly port: number;
  readonly token: string;
  readonly log: () => string;
  /** Uma mensagem do utilizador ao agente, na conversa indicada. */
  say(session: string, message: string): Promise<Reply>;
  /** Corre o cliente de linha de comandos do OpenClaw contra este Gateway. */
  cli(...args: string[]): Promise<string>;
  invoke(tool: string, args?: Record<string, unknown>, token?: string): Promise<Reply>;
  /** Para e volta a arrancar, como numa atualização. Pode mudar a configuração pelo caminho. */
  restart(change?: (config: string) => string): Promise<void>;
  stop(): Promise<void>;
}

export interface GatewayOptions {
  readonly plugin: boolean;
  readonly extraAllow?: string[];
  /** O endereço que "sudo astro rede" configura na VM. */
  readonly publicOrigin?: string;
  /** Sem isto, a memória fica sem base de dados e não há modelo. */
  readonly voiceSocket?: string;
  /** Substitui o npm, onde o ASTRO vê se há versões novas. */
  readonly registry?: string;
  /** Variáveis a mais para o processo. */
  readonly env?: Record<string, string>;
  /** Abre páginas através do proxy de fake-search.ts. */
  readonly fakeWeb?: boolean;
  /** Configuração feita por infra/host/modelos.sh, com o Claude Code real a falar com um servidor falso. */
  readonly accounts?: { readonly config: object; readonly env: Record<string, string> };
  readonly memory?: { readonly databaseUrl: string; readonly modelBaseUrl: string; readonly modelDir?: string };
}

/** Acrescenta à configuração-base um modelo e o acesso por HTTP à conversa. */
function withModel(config: string, baseUrl: string): string {
  const provider = { baseUrl, api: "openai-completions", apiKey: "x", models: [{ id: "falso", name: "falso", input: ["text", "image"] }] };
  return config
    .replace("defaults: {", 'defaults: { model: { primary: "falso/falso" },')
    .replace("gateway: {", `models: { mode: "merge", providers: { falso: ${JSON.stringify(provider)} } },
  gateway: { http: { endpoints: { chatCompletions: { enabled: true } } },`);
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

  // O pnpm partilha ficheiros entre projetos e o OpenClaw recusa plugins assim. Na VM, o npm copia-os.
  cpSync(join(ROOT, "node_modules/@openclaw/parallel-plugin"), join(home, "node_modules/@openclaw/parallel-plugin"), { recursive: true, dereference: true });
  symlinkSync(join(ROOT, "node_modules/openclaw"), join(home, "node_modules/openclaw"));

  let config = readFileSync(join(ROOT, "infra/openclaw/openclaw.json5"), "utf8")
    .replace("/opt/astro/packages/openclaw-plugin", pluginDir)
    .replace("/opt/astro/packages/openclaw-memory", join(ROOT, "packages/openclaw-memory"))
    .replace("/opt/astro/packages/openclaw-agenda", join(ROOT, "packages/openclaw-agenda"))
    .replace("/opt/astro/packages/openclaw-screen", join(ROOT, "packages/openclaw-screen"))
    .replace("/opt/astro/packages/openclaw-pc", join(ROOT, "packages/openclaw-pc"))
    .replace("/var/lib/astro/pc", join(home, "pc"))
    .replace("/opt/astro/packages/openclaw-documents", join(ROOT, "packages/openclaw-documents"))
    .replace("/var/lib/astro/documentos", join(home, "documentos"))
    .replace("/opt/astro/packages/openclaw-notes", join(ROOT, "packages/openclaw-notes"))
    .replace("/var/lib/astro/notas", join(home, "notas"))
    .replace("/opt/astro/packages/openclaw-google", join(ROOT, "packages/openclaw-google"))
    .replace("/opt/astro/packages/openclaw-home", join(ROOT, "packages/openclaw-home"))
    .replace("/opt/astro/packages/openclaw-improvements", join(ROOT, "packages/openclaw-improvements"))
    .replace("/opt/astro/packages/openclaw-watch", join(ROOT, "packages/openclaw-watch"))
    .replace("/var/lib/astro/vigia", join(home, "vigia"))
    .replace("/var/lib/astro-monitor", home)
    .replace("/opt/astro/packages/openclaw-agents", join(ROOT, "packages/openclaw-agents"))
    .replace("/opt/astro/packages/openclaw-web", join(ROOT, "packages/openclaw-web"))
    .replace("/opt/astro/packages/openclaw-models", join(ROOT, "packages/openclaw-models"))
    .replace("/opt/astro/runtime/node_modules", join(home, "node_modules"))
    .replaceAll("/opt/astro/agents", join(ROOT, "agents"))
    .replace('config: { modelDir: "/opt/astro/modelos" }', `config: ${JSON.stringify({ modelDir: options.memory?.modelDir })}`)
    .replace("/var/lib/astro/policy", dataDir)
    .replace('"astro-policy": { enabled: true', `"astro-policy": { enabled: ${options.plugin}`);
  config = config.replaceAll("/opt/astro/node/bin/node", process.execPath)
    .replaceAll("/opt/astro/packages/voice", join(ROOT, "packages/voice"));
  // Por omissão, nenhum teste fala com o npm verdadeiro.
  config = config.replace('"astro-improvements": { enabled: true', `"astro-improvements": { enabled: true, config: { registry: ${JSON.stringify(options.registry ?? "http://127.0.0.1:1")} }`);
  for (const tool of options.extraAllow ?? []) config = config.replace("allow: [\n", `allow: [\n"${tool}",`);
  if (options.fakeWeb) config = config.replace("fetch: { enabled: false }", "fetch: { enabled: false, useTrustedEnvProxy: true }")
    .replace('"astro-watch": { enabled: true, config: {', '"astro-watch": { enabled: true, config: { trustedProxy: true,');
  if (options.publicOrigin) config = config.replace("gateway: {", `gateway: { publicOrigin: ${JSON.stringify(options.publicOrigin)},`);
  if (options.memory) config = withModel(config, options.memory.modelBaseUrl);
  const configPath = join(home, "openclaw.json");
  writeFileSync(join(home, "base.json5"), config, { mode: 0o600 });
  writeFileSync(join(home, "modelo.json5"), JSON.stringify(options.accounts?.config ?? {}), { mode: 0o600 });
  writeFileSync(configPath, '{ $include: ["./base.json5", "./modelo.json5"] }', { mode: 0o600 });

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
    ASTRO_DATABASE_URL: options.memory?.databaseUrl ?? "postgres://ninguem@127.0.0.1:1/nada",
    ASTRO_WORKSHOP_SOCKET: join(home, "sem-oficina.sock"),
    ASTRO_VOICE_SOCKET: options.voiceSocket ?? join(home, "sem-voz.sock"),
    ...options.accounts?.env,
    ...options.env,
  };
  let child: ChildProcess;
  let exited: Promise<void>;
  const launch = () => {
    child = spawn(process.execPath, [ENTRY, "gateway", "--port", String(port)], { env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout?.on("data", (d) => (output += d));
    child.stderr?.on("data", (d) => (output += d));
    exited = new Promise<void>((ok) => child.once("exit", () => ok()));
  };
  const halt = async () => {
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
    await exited;
    clearTimeout(timer);
  };
  const ready = async () => {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && child.exitCode === null) {
      try {
        // 503 quer dizer que as políticas de ferramentas ainda estão a arrancar.
        if ((await gateway.invoke("sessions_list")).status !== 503) return;
      } catch {
        // O servidor ainda não aceita ligações.
      }
      await new Promise((ok) => setTimeout(ok, 500));
    }
    await gateway.stop();
    throw new Error(`O Gateway não arrancou:\n${output.slice(-3000)}`);
  };

  const gateway: Gateway = {
    healthFile: join(home, "estado.json"),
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
        body: JSON.stringify({ model: "openclaw/main", messages: [{ role: "user", content: message }] }),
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
    async restart(change) {
      await halt();
      if (change) writeFileSync(join(home, "base.json5"), change(readFileSync(join(home, "base.json5"), "utf8")), { mode: 0o600 });
      launch();
      await ready();
    },
    async stop() {
      await halt();
      rmSync(home, { recursive: true, force: true });
    },
  };

  launch();
  await ready();
  return gateway;
}
