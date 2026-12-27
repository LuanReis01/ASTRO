import { join } from "node:path";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createPages } from "./pages.ts";
import { registerVoice } from "./voice.ts";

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
    const socket = process.env["ASTRO_VOICE_SOCKET"];
    if (socket) registerVoice(api, socket);
    else api.logger.warn("astro-web: falta ASTRO_VOICE_SOCKET, a página fica sem voz");
  },
});
