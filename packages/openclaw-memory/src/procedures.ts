import { mentions, type Procedure, type Procedures } from "@astro/memory";
import { consumeApproval, keepUndo } from "@astro/policy";
import { readyNamed, recallReady } from "./ready.ts";
import type { ToolSession } from "./tools.ts";

export const PROCEDURE_TOOLS = ["astro_procedure_read", "astro_procedure_save", "astro_procedure_forget"];

const text = (description: string) => ({ type: "string", description });
const object = (properties: Record<string, unknown>, optional: Record<string, unknown> = {}) =>
  ({ type: "object", additionalProperties: false, properties: { ...properties, ...optional }, required: Object.keys(properties) });
/** O que tem texto, e mais nada: um procedimento simples é só passos. */
export const filled = (one: Procedure) => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== ""));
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
    tool("astro_procedure_read", "Ler um procedimento", "Lê os passos de um procedimento.",
      object({ name: NAME }),
      async ({ name }) => {
        const found = await procedures.get(name!) ?? readyNamed(name!);
        if (!found) throw new Error("Não existe um procedimento com esse nome.");
        return filled(found);
      }),

    tool("astro_procedure_save", "Aprender um procedimento",
      "Guarda como o usuário quer que algo seja feito, quando ele pede para você aprender. Com um nome que já existe, troca o que vier e deixa o resto como estava.",
      object({
        name: text("Curto e único, como ele diria: \"relatório da semana\""),
        use_when: text("Em que pedidos se usa, em uma frase"),
        steps: text("Os passos numerados, completos, com os detalhes que ele deu. Sem senhas nem códigos"),
      }, {
        knowledge: text("Só se ele disse: o que é preciso saber, como regras, contatos ou preferências"),
        quality: text("Só se ele disse: como se vê que ficou bem feito, e o que nunca fazer"),
        examples: text("Só se houver: um exemplo do resultado como ele gosta"),
      }),
      async ({ name, use_when, steps, knowledge, quality, examples }, toolCallId) => {
        authorize(toolCallId);
        const previous = await procedures.save({
          name: name!, useWhen: use_when!, steps: steps!, ...(knowledge !== undefined && { knowledge }), ...(quality !== undefined && { quality }), ...(examples !== undefined && { examples }),
        });
        const saved = JSON.stringify(await procedures.get(name!));
        keepUndo({
          kind: "memory", runId: session.runId, what: `${previous ? "mudar" : "aprender"} o procedimento "${name}"`,
          undo: async () => {
            // Mudou ou foi esquecido entretanto: repor trazia de volta o que a pessoa já não quer.
            if (JSON.stringify(await procedures.get(name!)) !== saved) throw new Error("Esse procedimento já mudou depois disso.");
            if (previous) await procedures.save(previous);
            else await procedures.forget(name!);
          },
        });
        return { saved: name, ...(previous ? { replaced: filled(previous) } : {}) };
      }),

    tool("astro_procedure_forget", "Esquecer um procedimento", "Apaga um procedimento de vez. Só quando o usuário pedir.",
      object({ name: NAME }),
      async ({ name }, toolCallId) => {
        authorize(toolCallId);
        if (!(await procedures.forget(name!))) {
          throw new Error(readyNamed(name!) ? "Esse já vem com o ASTRO e não se apaga. Ensinar outro com o mesmo nome fica no lugar dele." : "Não existe um procedimento com esse nome.");
        }
        return { forgotten: name };
      }),
  ];
}

const stepsOf = (one: Procedure) => {
  const { name, useWhen: _, steps, ...more } = filled(one);
  return `Passos de ${JSON.stringify(name)}: ${JSON.stringify(steps)}${Object.keys(more).length ? ` ${JSON.stringify(more)}` : ""}`;
};

/** Os nomes dos que a pessoa ensinou, e os passos dos que a mensagem refere, para poupar uma volta ao modelo. Dos que já vêm com o ASTRO, só o que o pedido chama. */
export async function recallProcedures(procedures: Procedures, message: string): Promise<string | undefined> {
  const all = await procedures.list();
  const wanted = all.filter(({ name }) => mentions(message, name)).slice(0, 2);
  const { one, names } = wanted.length ? {} : recallReady(message, all);
  const lines = [
    ...all.length ? [
      "Procedimentos que o usuário ensinou (siga-os quando o pedido for esse; os passos leem-se com astro_procedure_read):",
      JSON.stringify(all.map(({ name, useWhen }) => ({ name, use_when: useWhen }))),
    ] : [],
    ...wanted.map(stepsOf),
    ...one ? ["Procedimento que você já traz para um pedido destes. O que o usuário disser, ou tiver ensinado, vale mais. Se fizer uma pergunta, releia os passos com astro_procedure_read depois da resposta:", stepsOf(one)] : [],
    ...names ? [`Procedimentos que você já traz: ${JSON.stringify(names)}`] : [],
  ];
  return lines.length ? lines.join("\n") : undefined;
}
