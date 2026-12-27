import { mentions, type Procedures } from "@astro/memory";
import { consumeApproval } from "@astro/policy";
import type { ToolSession } from "./tools.ts";

export const PROCEDURE_TOOLS = ["astro_procedure_read", "astro_procedure_save", "astro_procedure_forget"];

const text = (description: string) => ({ type: "string", description });
const object = (properties: Record<string, unknown>) =>
  ({ type: "object", additionalProperties: false, properties, required: Object.keys(properties) });
const NAME = text("O nome do procedimento");

export function createProcedureTools(procedures: Procedures, session: ToolSession) {
  const authorize = (toolCallId: string) => {
    if (!consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização do usuário para mexer nos procedimentos.");
  };
  const tool = (
    name: string, label: string, description: string, parameters: object,
    run: (params: Record<string, string>, toolCallId: string) => Promise<unknown>,
  ) => ({
    name, label, description, parameters,
    catalogMode: "direct-only" as const,
    async execute(toolCallId: string, params: unknown) {
      session.assertCurrent();
      const details = await run(params as Record<string, string>, toolCallId);
      return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
    },
  });

  return [
    tool("astro_procedure_read", "Ler um procedimento", "Lê os passos de um procedimento que o usuário ensinou.",
      object({ name: NAME }),
      async ({ name }) => {
        const found = await procedures.get(name!);
        if (!found) throw new Error("Não existe um procedimento com esse nome.");
        return found;
      }),

    tool("astro_procedure_save", "Aprender um procedimento",
      "Guarda como o usuário quer que algo seja feito, quando ele pede para você aprender. Com um nome que já existe, troca os passos e devolve os antigos.",
      object({
        name: text("Curto e único, como ele diria: \"relatório da semana\""),
        use_when: text("Em que pedidos se usa, em uma frase"),
        steps: text("Os passos numerados, completos, com os detalhes que ele deu. Sem senhas nem códigos"),
      }),
      async ({ name, use_when, steps }, toolCallId) => {
        authorize(toolCallId);
        const previous = await procedures.save({ name: name!, useWhen: use_when!, steps: steps! });
        return { saved: name, ...(previous ? { replaced: previous } : {}) };
      }),

    tool("astro_procedure_forget", "Esquecer um procedimento", "Apaga um procedimento de vez. Só quando o usuário pedir.",
      object({ name: NAME }),
      async ({ name }, toolCallId) => {
        authorize(toolCallId);
        if (!(await procedures.forget(name!))) throw new Error("Não existe um procedimento com esse nome.");
        return { forgotten: name };
      }),
  ];
}

/** Os nomes de todos, e os passos dos que a mensagem refere, para poupar uma volta ao modelo. */
export async function recallProcedures(procedures: Procedures, message: string): Promise<string | undefined> {
  const all = await procedures.list();
  if (all.length === 0) return undefined;
  const wanted = all.filter(({ name }) => mentions(message, name)).slice(0, 2);
  return [
    "Procedimentos que o usuário ensinou (siga-os quando o pedido for esse; os passos leem-se com astro_procedure_read):",
    JSON.stringify(all.map(({ name, useWhen }) => ({ name, use_when: useWhen }))),
    ...wanted.map(({ name, steps }) => `Passos de ${JSON.stringify(name)}: ${JSON.stringify(steps)}`),
  ].join("\n");
}
