/**
 * Enganos do modelo gratuito que se veem antes de agir. Recusa-se a chamada, e ele tenta outra vez com a explicação.
 * Não importa nada: a prova com o modelo verdadeiro (tests/pedidos/corre.mjs) leva este ficheiro para a VM.
 */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const BRACKETS = /\[[^\]\n]{2,160}\]|\{[^{}\n]{2,160}\}|<[^<>\n]{2,160}>/g;
/** O que se escreve num espaço por preencher. "[1]" ou "[URGENTE]" são texto normal. */
const FILL = new RegExp("^(?:(?:o|a|os|as|um|uma) )?(?:seu|sua|teu|tua|meu|minha|nome|escrev\\w*|insir\\w*|inserir|coloque|colocar|coloca|preench\\w*|complet\\w*|adicion\\w*|acrescent\\w*|indique|indicar|inclua|incluir"
  + "|data|hora|valor|endereco|morada|telefone|contat?c?to|assinatura|cargo|empresa|destinatario|remetente|assunto|corpo|mensagem|texto|motivo|detalhes?|your|name|insert)\\b|\\baqui\\b|\\.\\.\\.|…");

/** Os espaços que ficaram por preencher num texto: "[Seu Nome]". Os que a própria pessoa disse não contam. */
export const blanksIn = (text: string, said = ""): string[] =>
  (text.match(BRACKETS) ?? []).filter((one) => !one.includes("@") && !said.includes(one) && FILL.test(plain(one.slice(1, -1)).trim()));

/** "Cria o modo trabalho: abre o Word": é para guardar, e não para fazer já. */
const SAVES = /\b(?:(?:cria|crie|criar|monta|monte|montar|guarda|guarde|guardar|configura|configure|configurar|prepara|prepare|preparar)(?: me)? (?:(?:o|a|um|uma|esta|essa|este|esse|nova|novo) )*(?:rotina|modo)|(?:faz|faca|quero|queria)(?: me)? (?:um|uma) (?:nova |novo )?(?:rotina|modo)|(?:quando|sempre que) eu disser)\b/;
export const savesRoutine = (said: string): boolean => SAVES.test(plain(said).replace(/[^\p{L}\p{N}]+/gu, " "));

/** O que se escreve em nome da pessoa. */
const WRITES: Readonly<Record<string, readonly string[]>> = { astro_mail_send: ["subject", "body"], astro_message: ["text"] };
const ROUTINE_STEPS = ["open", "close", "window", "app_volume", "sound", "lock"];
const STEPS_AT_HOME = ["astro_home_set", "astro_home_say", "astro_home_alexa"];

/** Porque é que esta chamada não serve, para o modelo a corrigir, ou nada. `routines`: há onde guardar uma rotina. */
export function slipOf(toolName: string, params: Readonly<Record<string, unknown>>, said: string, routines: boolean): string | undefined {
  const blanks = (WRITES[toolName] ?? []).flatMap((name) => blanksIn(String(params[name] ?? ""), said));
  if (blanks.length) {
    return `O texto tem espaços por preencher: ${[...new Set(blanks)].join(", ")}. Nada foi enviado nem mostrado. Chame de novo com o texto final e curto, só com o que a pessoa disse. `
      + "Se não sabe o nome dela, não assine. Se só vai um documento, basta dizer o que segue em anexo.";
  }
  const acts = STEPS_AT_HOME.includes(toolName) || toolName === "astro_pc" && ROUTINE_STEPS.includes(String(params["action"]));
  return acts && routines && savesRoutine(said)
    ? "A pessoa quer guardar isto com um nome, e não que se faça agora. Nada foi feito. Use astro_home_routine com action save, o nome e todos os passos." : undefined;
}
