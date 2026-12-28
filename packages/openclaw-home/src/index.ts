import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { HOME_URL, withHome } from "./connection.ts";
import { createTools, TOOLS } from "./tools.ts";

/** O OpenClaw pode carregar o plugin mais do que uma vez no mesmo processo. */
const KEY = Symbol.for("astro.home.token");
const shared = globalThis as { [KEY]?: string };

/** Lê o acesso e tira-o do ambiente, para os programas que o Gateway abre não o herdarem. */
function takeToken(): string | undefined {
  const token = process.env["ASTRO_HOME_TOKEN"];
  delete process.env["ASTRO_HOME_TOKEN"];
  if (token) shared[KEY] = token;
  return shared[KEY];
}

export default definePluginEntry({
  id: "astro-home",
  name: "ASTRO Home",
  description: "Controla as lâmpadas de casa e fala pela Alexa, através do Home Assistant",
  register(api) {
    const token = takeToken();
    const url = process.env["ASTRO_HOME_URL"] ?? HOME_URL;
    // Sem a casa instalada, o modelo nem vê as ferramentas.
    if (!token) return;
    api.registerTool({
      contextVersion: 2,
      create: (context) => context.senderIsOwner === true
        ? createTools((run) => withHome(url, token, run), { runId: context.runId, assertCurrent: context.assertInvocationCurrent })
        : null,
    }, { names: TOOLS });
  },
});
