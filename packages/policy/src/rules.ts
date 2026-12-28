import type { Level } from "./decide.ts";

/** Um nível para a ferramenta toda, ou um nível por valor do parâmetro `action`. */
export type ToolRule = Level | { readonly actions: Readonly<Record<string, Level>> };
export type Rules = Readonly<Record<string, ToolRule>>;

/**
 * Classificação das ferramentas. O que não está aqui é recusado.
 *
 * `web_fetch` e `browser` ficam de fora de propósito: um URL escolhido pelo
 * modelo pode levar dados da memória para fora. Entram com o agente leitor.
 */
export const RULES: Rules = {
  web_search: 1,
  memory_search: 1,
  memory_get: 1,
  session_status: 1,
  sessions_list: 1,
  sessions_history: 1,
  sessions_search: 1,
  get_goal: 1,
  create_goal: 1,
  update_goal: 1,
  progress_card: 1,
  ask_user: 1,

  // O plugin de memória pede ainda aprovação para guardar em nome do utilizador
  // numa conversa que já leu conteúdo externo.
  astro_memory_search: 1,
  astro_memory_save: 1,
  astro_memory_correct: 1,
  astro_memory_forget: 2,

  // Um procedimento muda o que o ASTRO faz daí em diante: depois de conteúdo externo, o plugin pede aprovação.
  astro_procedure_read: 1,
  astro_procedure_save: 1,
  astro_procedure_forget: 2,

  // O plugin da agenda pede aprovação para marcar ou cancelar numa conversa que já leu conteúdo externo.
  astro_agenda_create: 1,
  astro_agenda_list: 1,
  astro_agenda_cancel: 1,

  // O plugin do ecrã pede aprovação se a mensagem da pessoa não pedir para olhar.
  astro_screen_look: 1,

  // Lê só o que a pessoa enviou nesta conversa. Conta como conteúdo externo.
  astro_document_read: 1,
  // O plugin do Google pede aprovação para criar um evento numa conversa que já leu conteúdo externo.
  astro_calendar_list: 1,
  astro_calendar_create: 1,
  astro_mail_search: 1,
  astro_mail_read: 1,
  astro_mail_send: 2,
  // Acender uma lâmpada ou falar em casa desfaz-se logo. Uma ordem livre à Alexa pode comprar ou telefonar.
  astro_home_list: 1,
  astro_home_light: 1,
  astro_home_say: 1,
  astro_home_alexa: 2,

  // Aprovar uma melhoria é o que autoriza construí-la, por isso é sempre a pessoa a confirmar.
  astro_improvements: { actions: { list: 1, search: 1, reject: 1, approve: 2 } },

  message: { actions: { send: 2, reply: 2, delete: 3 } },
};
