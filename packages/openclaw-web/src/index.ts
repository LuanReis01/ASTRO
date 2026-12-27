import { join } from "node:path";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createPages } from "./pages.ts";

export default definePluginEntry({
  id: "astro-web",
  name: "ASTRO Web",
  description: "Publica a página de conversa do ASTRO em /astro/",
  register(api) {
    // Só ficheiros públicos. Quem protege a conversa é o emparelhamento do dispositivo, no WebSocket.
    api.registerHttpRoute({
      path: "/astro",
      match: "prefix",
      auth: "plugin",
      handler: createPages("/astro", join(import.meta.dirname, "public")),
    });
  },
});
