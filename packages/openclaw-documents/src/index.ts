import { offerErase } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { offerDocuments } from "./bridge.ts";
import { contextFor } from "./context.ts";
import { registerDoor } from "./door.ts";
import { TOOL, WRITE } from "./name.ts";
import { readPages } from "./read.ts";
import { fetchInto } from "./fetched.ts";
import { Shelf } from "./shelf.ts";
import { createTool, onlyShort } from "./tool.ts";
import { createWriter } from "./write.ts";

const TIDY_MS = 6 * 60 * 60_000;
export default definePluginEntry({
  id: "astro-documents",
  name: "ASTRO Documents",
  description: "Lê os PDFs e as fotos que a pessoa envia pela página, e faz documentos Word, Excel e PDF",
  register(api) {
    const dataDir = api.pluginConfig?.["dataDir"];
    if (typeof dataDir !== "string") throw new Error("astro-documents: falta a pasta dos documentos");
    const shelf = new Shelf(dataDir);
    offerDocuments({
      list: (sessionKey) => shelf.of(sessionKey).map(({ id, name, kind, pages }) => ({ id, name, kind, pages })),
      read: (sessionKey, id, range, signal) => readPages(shelf, sessionKey, id, range, signal),
      isNew: (runId) => shelf.sent(runId),
      take: (sessionKey, file) => fetchInto(shelf, sessionKey, file),
      find: (sessionKey, wanted, exact) => shelf.find(sessionKey, wanted, exact),
      bytes: (id) => shelf.bytes(id),
    });
    offerErase("documents", async () => shelf.clear());
    registerDoor(api, shelf, "/astro/arquivo", api.config.agents?.defaults?.userTimezone ?? "UTC");

    api.registerTool({
      contextVersion: 2,
      create: ({ senderIsOwner, sessionKey, assertInvocationCurrent }) => senderIsOwner === true && sessionKey !== undefined
        ? createTool((id, range, signal) => readPages(shelf, sessionKey, id, range, signal), assertInvocationCurrent)
        : null,
    }, { names: [TOOL] });

    api.registerTool({
      contextVersion: 2,
      create: ({ senderIsOwner, sessionKey, runId, assertInvocationCurrent }) => senderIsOwner === true && sessionKey !== undefined
        ? createWriter(shelf, { sessionKey, runId, assertCurrent: assertInvocationCurrent, note: (line) => api.logger.info(`astro-documents: ${line}`) })
        : null,
    }, { names: [WRITE] });

    api.on("before_prompt_build", (_event, { sessionKey, runId, toolAuthority }) => {
      if (sessionKey === undefined || !toolAuthority?.allows(TOOL)) return undefined;
      const prependContext = contextFor(shelf.of(sessionKey), runId);
      return prependContext === undefined ? undefined : { prependContext };
    }, { requiresToolAuthority: true });

    api.on("tool_result_persist", (event) => (event.toolName === TOOL ? { message: onlyShort(event.message) } : undefined));

    api.registerService({
      id: "astro-documents",
      apiVersion: 2,
      start({ scheduler }) {
        scheduler.schedule({ id: "arrumar", delayMs: TIDY_MS, everyMs: TIDY_MS, run: async () => shelf.tidy() });
      },
    });
  },
});
