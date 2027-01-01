import { createExposure } from "@astro/memory/exposure";
import { offerErase, offerPrepare } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { offerVault } from "./bridge.ts";
import { createDav } from "./dav.ts";
import { createGuard } from "./guard.ts";
import { Keys } from "./keys.ts";
import { registerMethods } from "./methods.ts";
import { createTool, exact, NOTES } from "./tool.ts";
import { Vault } from "./vault.ts";

const TIDY_MS = 6 * 60 * 60_000;
const DOOR = "/astro/cofre";
/** O OpenClaw pode carregar o plugin mais do que uma vez no mesmo processo: as notas e as mudanças a meio têm de ser as mesmas. */
const KEY = Symbol.for("astro.notes.kept");
const shared = globalThis as { [KEY]?: { readonly vault: Vault; readonly keys: Keys } };

export default definePluginEntry({
  id: "astro-notes",
  name: "ASTRO Notas",
  description: "O cofre de notas da pessoa, que ela abre no Obsidian do PC e do telemóvel",
  register(api) {
    const dataDir = api.pluginConfig?.["dataDir"];
    if (typeof dataDir !== "string" || !dataDir.startsWith("/")) throw new Error("astro-notes: dataDir tem de ser um caminho absoluto");
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-notes: falta a variável ASTRO_DATABASE_URL");
    const zone = api.config.agents?.defaults?.userTimezone ?? "UTC";
    const { vault, keys } = (shared[KEY] ??= { vault: new Vault(dataDir, zone), keys: new Keys(dataDir) });
    const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 5_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-notes: ${error.message}`));
    const { isExposed, markExposed } = createExposure(pool);

    const dav = createDav(vault, keys, {
      path: DOOR, socket: process.env["ASTRO_TAILSCALE_SOCKET"] ?? "/run/tailscale/tailscaled.sock", warn: (text) => api.logger.warn(`astro-notes: ${text}`),
    });
    api.registerHttpRoute({ path: DOOR, match: "prefix", auth: "plugin", handler: dav });
    registerMethods(api, vault, keys, DOOR);

    offerVault(async () => (await vault.all()).filter((one) => !one.folder).map(({ path, size }) => ({ path, size, bytes: async () => (await vault.bytes(path))! })));
    // Sem as senhas, um aparelho que ainda tenha as notas não as volta a pôr aqui.
    offerErase("notes", async () => { keys.clear(); await vault.clear(); });

    api.registerTool({
      contextVersion: 2,
      create: ({ senderIsOwner, sessionId, runId, assertInvocationCurrent }) => senderIsOwner === true && sessionId !== undefined
        ? createTool(vault, { runId, zone, assertCurrent: assertInvocationCurrent, expose: () => markExposed(sessionId) })
        : null,
    }, { names: [NOTES] });
    const guard = createGuard(vault, isExposed);
    api.on("before_tool_call", (event, context) => guard({
      toolName: event.toolName, params: event.params, toolCallId: event.toolCallId, runId: event.runId ?? context.runId,
      sessionId: context.sessionId, senderIsOwner: context.requester?.senderIsOwner,
    }));

    api.registerService({
      id: "astro-notes", apiVersion: 2,
      start({ scheduler }) {
        offerPrepare(NOTES, (params) => exact(vault, params));
        scheduler.schedule({ id: "arrumar", delayMs: 60_000, everyMs: TIDY_MS, run: () => vault.tidy() });
      },
      stop: async () => { offerPrepare(NOTES, undefined); await vault.flush(); await pool.end(); },
    });
  },
});
