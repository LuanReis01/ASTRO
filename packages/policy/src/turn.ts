interface Prompt { readonly prompt?: string | undefined; readonly currentUserMessage?: string | undefined }
interface Turn {
  readonly sessionKey?: string | undefined;
  readonly trigger?: string | undefined;
  readonly inputProvenance?: { readonly kind: string } | undefined;
}

/** Os avisos que o OpenClaw junta à mensagem. Não foi a pessoa que os escreveu. */
const NOTES = /^\s*(?:System(?: \([^)\n]*\))?:|\[media attached)[^\n]*/gim;
/** Um ficheiro de texto enviado por outra aplicação vem dentro da mensagem, no fim. Quem o escreveu pode não ter sido ela. */
const FILES = /<file name=|<<<EXTERNAL_UNTRUSTED_CONTENT/;

/** A mensagem traz um ficheiro ou outro texto de fora. */
export const bringsOutside = ({ prompt }: Prompt): boolean => FILES.test(prompt ?? "");

/** Uma conversa da pessoa, e não a de um agente, de uma tarefa ou de um teste feito no terminal. */
export const isTalk = (sessionKey: string | undefined): sessionKey is string => sessionKey !== undefined && !/^agent:[^:]+:(?:explicit|subagent|cron):/.test(sessionKey);

/**
 * O que a pessoa disse nesta volta, ou nada quando a volta não é dela. Só isto pode valer como autorização.
 * O OpenClaw 2026.11.35 só preenche `currentUserMessage` com alguns modelos, e não com os do ASTRO: o resto
 * decide-se por quem começou a volta. Sem o saber, não vale.
 */
export function personSaid(event: Prompt, { sessionKey, trigger, inputProvenance }: Turn): string {
  if (trigger !== "user" || (inputProvenance?.kind ?? "external_user") !== "external_user") return "";
  if (sessionKey !== undefined && /^agent:[^:]+:(?:subagent|cron):/.test(sessionKey)) return "";
  return (event.currentUserMessage ?? event.prompt ?? "").split(FILES)[0]!.replace(NOTES, "").trim();
}
