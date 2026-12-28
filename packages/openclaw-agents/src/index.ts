import { createExposure } from "@astro/memory/exposure";
import { askDocument, askDocuments } from "@astro/openclaw-documents/bridge";
import { createTool as createReader } from "@astro/openclaw-documents/tool";
import { agentOf } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { offerDue } from "./bridge.ts";
import { createGuard, PAGES, RESEARCH, TOOLS } from "./guard.ts";
import { Given } from "./links.ts";
import { Runs } from "./runs.ts";
import { Tasks } from "./tasks.ts";
import { createAgentTools, createTasksTool } from "./tools.ts";

const siteOf = (url: unknown) => URL.canParse(String(url)) ? new URL(String(url)).hostname : "um endereço inválido";
/** O motivo vem embrulhado no aviso que o OpenClaw põe em tudo o que é de fora. */
function reasonOf(error: string, result: unknown): string {
  if (error.startsWith("ASTRO:")) return "endereço recusado";
  const [, status, late] = /---\\n(?:Web fetch failed \((\d{3})\)|(request timed out))/.exec(JSON.stringify(result) ?? "") ?? [];
  return status ?? (late ? "demorou demais" : "erro");
}

export default definePluginEntry({
  id: "astro-agents",
  name: "ASTRO Agents",
  description: "Agentes especializados e lista de tarefas",
  register(api) {
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-agents: falta a variável ASTRO_DATABASE_URL");
    const zone = api.config.agents?.defaults?.userTimezone;
    if (!zone) throw new Error("astro-agents: falta agents.defaults.userTimezone");
    const warn = (message: string) => api.logger.warn(`astro-agents: ${message}`);
    const pool = new pg.Pool({ connectionString, max: 3, connectionTimeoutMillis: 5_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => warn(error.message));
    const tasks = new Tasks(pool);
    const runs = new Runs(api.runtime.subagent, { info: (message) => api.logger.info(`astro-agents: ${message}`), warn });
    const given = new Given();
    const guard = createGuard(createExposure(pool).isExposed, (sessionKey) => runs.of(sessionKey));

    api.registerTool({
      contextVersion: 2,
      create(context) {
        const { sessionKey } = context;
        if (sessionKey === undefined) return null;
        const session = { runId: context.runId, assertCurrent: context.assertInvocationCurrent };
        const agent = agentOf(sessionKey);
        // Um agente não chama outros: só tem o que é seu.
        if (agent !== undefined) {
          const run = runs.of(sessionKey);
          if (agent === "tarefas" && run) return createTasksTool(tasks, zone, session);
          const documents = run?.documents;
          if (agent !== "documentos" || !documents) return null;
          return createReader(async (id, range, signal) => (documents.ids.includes(id) ? askDocument(documents.sessionKey, id, range, signal) : undefined),
            session.assertCurrent, PAGES);
        }
        if (context.senderIsOwner !== true) return null;
        return [...createAgentTools(runs, zone, { links: () => given.of(sessionKey), documents: () => askDocuments(sessionKey), sessionKey }, session), createTasksTool(tasks, zone, session)];
      },
    }, { names: [...TOOLS, PAGES] });

    api.on("before_prompt_build", (event, context) => {
      // Só há esta ferramenta quando a mensagem é do próprio dono.
      if (context.sessionKey && context.toolAuthority?.allows(RESEARCH)) given.note(context.sessionKey, event.currentUserMessage ?? event.prompt);
      return undefined;
    }, { requiresToolAuthority: true });

    api.on("before_tool_call", (event, context) => guard.before({
      toolName: event.toolName,
      params: event.params,
      toolCallId: event.toolCallId,
      runId: event.runId ?? context.runId,
      sessionId: context.sessionId,
      sessionKey: context.sessionKey,
      senderIsOwner: context.requester?.senderIsOwner,
    }));

    // Os endereços que o agente encontrou passam a poder abrir-se. Se isto falhar, abre menos, nunca mais.
    api.on("after_tool_call", (event, context) => {
      const run = runs.of(context.sessionKey);
      if (run?.agent !== "pesquisa") return;
      if (event.error !== undefined) {
        // Só o site: o registo não guarda o que se pesquisou, e o erro traz texto da própria página.
        if (event.toolName === "web_fetch") warn(`pesquisa: ${siteOf(event.params["url"])} não abriu: ${reasonOf(event.error, (event.result as { details?: unknown } | undefined)?.details)}`);
        return;
      }
      run.seen.read(JSON.stringify(event.result ?? ""));
      if (event.toolName === "web_fetch") run.seen.opened.add(String(event.params["url"]));
    });

    api.registerService({
      id: "astro-agents",
      start: () => { runs.open(); offerDue((date) => tasks.due(date)); },
      stop: () => { offerDue(undefined); return pool.end(); },
    });
  },
});
