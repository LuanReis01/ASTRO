import { join } from "node:path";
import { createExposure } from "@astro/memory/exposure";
import { offerSigns } from "@astro/openclaw-watch/signs";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { registerDoor } from "./door.ts";
import { Hub } from "./hub.ts";
import { createTool, TOOL } from "./tools.ts";

/** O OpenClaw pode carregar o plugin mais do que uma vez no mesmo processo: o PC tem de ser o mesmo. */
const KEY = Symbol.for("astro.pc.hub");
const shared = globalThis as { [KEY]?: Hub };

export default definePluginEntry({
  id: "astro-pc",
  name: "ASTRO PC",
  description: "Ações autorizadas no PC, pelo agente do Windows",
  register(api) {
    const dataDir = api.pluginConfig?.["dataDir"];
    if (typeof dataDir !== "string" || !dataDir.startsWith("/")) throw new Error("astro-pc: dataDir tem de ser um caminho absoluto");
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-pc: falta a variável ASTRO_DATABASE_URL");
    const hub = (shared[KEY] ??= new Hub(join(dataDir, "computador.json")));
    offerSigns({ pc: () => (hub.name === undefined ? undefined : hub.online) });
    const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 5_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-pc: ${error.message}`));
    const { markExposed } = createExposure(pool);
    registerDoor(api, hub, "/astro/pc", process.env["ASTRO_TAILSCALE_SOCKET"] ?? "/run/tailscale/tailscaled.sock");

    api.registerTool({
      contextVersion: 2,
      create({ senderIsOwner, sessionId, runId, assertInvocationCurrent }) {
        // Sem um PC registado, o modelo nem vê a ferramenta. Uma tarefa agendada não é o dono.
        if (hub.name === undefined || senderIsOwner !== true || sessionId === undefined) return null;
        return createTool(hub, { runId, assertCurrent: assertInvocationCurrent, expose: () => markExposed(sessionId) });
      },
    }, { names: [TOOL] });

    api.registerService({ id: "astro-pc", start() {}, stop: () => pool.end() });
  },
});
