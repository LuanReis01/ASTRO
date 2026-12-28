import { allowedByPolicy } from "@astro/policy";
import { createExposure } from "@astro/memory/exposure";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { HOME_URL, withHome } from "./connection.ts";
import { Door } from "./door.ts";
import { createGuard } from "./guard.ts";
import { findDevice } from "./home.ts";
import { AccountsClient } from "./service.ts";
import { ordersDone, Shortcut } from "./shortcut.ts";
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
  description: "Controla os aparelhos de casa e fala pela Alexa, através do Home Assistant",
  register(api) {
    const token = takeToken();
    const url = process.env["ASTRO_HOME_URL"] ?? HOME_URL;
    // Sem a casa instalada, o modelo nem vê as ferramentas.
    if (!token) return;
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-home: falta a variável ASTRO_DATABASE_URL");
    const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 3_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-home: ${error.message}`));
    const { isExposed } = createExposure(pool);

    const home = <T>(run: Parameters<typeof withHome<T>>[2]) => withHome(url, token, run);
    const accounts = new AccountsClient(process.env["ASTRO_HOME_SOCKET"] ?? "/run/astro-casa-contas.sock");
    const door = new Door(accounts);
    door.register(api);

    api.registerTool({
      contextVersion: 2,
      create: ({ senderIsOwner, sessionKey, runId, assertInvocationCurrent }) => senderIsOwner === true
        ? createTools(home, {
          sync: accounts.sync,
          open: async (account) => {
            if (sessionKey === undefined) throw new Error("Só dá para ligar uma conta a partir da página do ASTRO.");
            await door.open(account, sessionKey);
          },
        }, { runId, assertCurrent: assertInvocationCurrent })
        : null,
    }, { names: TOOLS });

    // Sem a base de dados não se sabe o que a conversa leu, e as luzes não podem deixar de obedecer: pergunta-se só pelo resto.
    const guard = createGuard((sessionId) => isExposed(sessionId).catch(() => true), (name) => home((send) => findDevice(send, name)));
    api.on("before_tool_call", (event, context) => guard({
      toolName: event.toolName, params: event.params, toolCallId: event.toolCallId, runId: event.runId ?? context.runId, sessionId: context.sessionId,
    }));

    const shortcut = new Shortcut(home, (runId) => allowedByPolicy({ toolName: "astro_home_set", params: {}, runId }));
    // O OpenClaw não diz a este hook quem escreveu: a página do dono, que tem este acesso, marca o pedido antes de o enviar.
    api.registerGatewayMethod("astro.home.mine", async ({ params, respond }) => {
      shortcut.expect(params["runId"]);
      respond(true, {});
    }, { scope: "operator.admin" });
    api.on("before_agent_reply", async (event, { runId }) => {
      const text = await shortcut.reply(event.cleanedBody, runId);
      return text === undefined ? undefined : { handled: true, reply: { text } };
    }, { eligibleTriggers: ["user"] });
    // O OpenClaw esconde do modelo as respostas que não são dele. Sem este aviso, veria uma ordem por cumprir e podia repeti-la.
    api.on("before_prompt_build", ({ messages }) => {
      const done = ordersDone(messages);
      return done.length ? { prependContext: `Você já cumpriu e respondeu, antes desta mensagem: ${done.map((one) => JSON.stringify(one)).join(", ")}. Não repita.` } : undefined;
    });

    api.registerService({ id: "astro-home", start() {}, stop: () => pool.end() });
  },
});
