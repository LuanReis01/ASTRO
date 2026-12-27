import { recordApproval } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { Asked } from "./asked.ts";
import { createTool, TOOL, withoutPicture, type Nodes } from "./screen.ts";

const block = (reason: string) => ({ block: true, blockReason: `ASTRO: ${reason}` });

export default definePluginEntry({
  id: "astro-screen",
  name: "ASTRO Screen",
  description: "Vê o ecrã do PC quando a pessoa pede",
  register(api) {
    const asked = new Asked();
    const nodes = api.runtime.nodes as Nodes;

    api.registerTool({
      contextVersion: 2,
      create: (context) => context.senderIsOwner === true
        ? createTool(nodes, { runId: context.runId, assertCurrent: context.assertInvocationCurrent })
        : null,
    }, { names: [TOOL] });

    api.on("before_prompt_build", (event, context) => {
      if (context.runId) asked.note(context.runId, event.currentUserMessage ?? event.prompt);
      return undefined;
    }, { requiresToolAuthority: true });

    api.on("before_tool_call", ({ toolName, toolCallId, runId = undefined }, context) => {
      if (toolName !== TOOL) return undefined;
      const run = runId ?? context.runId;
      if (context.requester?.senderIsOwner !== true || toolCallId === undefined) return block("só o próprio usuário pode mostrar a tela.");
      if (asked.has(run)) {
        recordApproval(run, toolCallId);
        return undefined;
      }
      return {
        requireApproval: {
          title: "ASTRO: olhar para a tela do PC?",
          description: "Uma imagem da tela vai para o modelo de IA que está respondendo.",
          severity: "warning" as const,
          allowedDecisions: ["allow-once" as const, "deny" as const],
          timeoutMs: 600_000,
          onResolution: (decision: string) => { if (decision === "allow-once") recordApproval(run, toolCallId); },
        },
      };
    });

    api.on("tool_result_persist", (event) => (event.toolName === TOOL ? { message: withoutPicture(event.message) } : undefined));
  },
});
