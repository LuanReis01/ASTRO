import { GROUPS, OPEN } from "./tools.ts";

/**
 * Não faz nada por si: o pedido seguinte vê que foi chamada e leva as ferramentas pedidas. Cada uma
 * continua a passar pela política e pelas autorizações.
 */
export const createOpener = () => ({
  name: OPEN,
  label: "Abrir ferramentas",
  description: "Você tem mais ferramentas do que as que vê. Se o pedido precisar de uma destas, abra o conjunto e continue, sem anunciar:",
  parameters: {
    type: "object" as const,
    additionalProperties: false,
    required: ["groups"],
    properties: { groups: { type: "array" as const, minItems: 1, items: { type: "string" as const, enum: GROUPS.map((group) => group.name) } } },
  },
  async execute() {
    return { content: [{ type: "text" as const, text: "Abertas. Use-as agora para o que a pessoa pediu." }], details: {} };
  },
});
