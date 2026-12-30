/**
 * Os agentes especializados e as únicas ferramentas de cada um. Um agente lê conteúdo que pode
 * tentar manipulá-lo, por isso não tem mais nada: nem memória, nem e-mail, nem outras conversas.
 */
export const AGENT_TOOLS = {
  pesquisa: ["web_search", "astro_web_read"],
  documentos: ["astro_document_pages"],
  tarefas: ["astro_tasks"],
  programacao: ["astro_code_run"],
  // Só pensa e escreve: planeia os trabalhos longos e redige o resultado.
  coordenacao: [],
  // Confere o trabalho dos outros, e discute decisões, só com o que o código lhe entrega.
  auditor: [],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type Agent = keyof typeof AGENT_TOOLS;

/** O agente especializado dono desta conversa, ou nada se é o ASTRO principal. */
export function agentOf(sessionKey: string | undefined): Agent | undefined {
  const id = /^agent:([^:]+):/.exec(sessionKey ?? "")?.[1];
  return id !== undefined && Object.hasOwn(AGENT_TOOLS, id) ? id as Agent : undefined;
}
