/**
 * `free` é ele a pedir os modelos gratuitos. `sticky` são os pedidos que, por si só, não dizem
 * nada: seguem o que a conversa já fazia.
 */
export type Kind = "complex" | "everyday" | "free" | "sticky";

/** Sem acentos, para que "análise" e "analise" ou "folha de cálculo" e "folha de calculo" sejam iguais. */
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const words = (...alternatives: string[]) => new RegExp(`\\b(?:${alternatives.join("|")})\\b`);

const VERB = "us[ae]r?|mud[ae]r?|pass[ae]r?|troc[ae]r?|volt[ae]r?|respond[ae]r?|faz|faca|pens[ae]r?";
const ASK_PRO = new RegExp(`\\b(?:${VERB})\\b[^.!?\\n]{0,30}\\b(?:pro|sonnet|claude)\\b|\\bmodo (?:pro|complexo)\\b`);
const ASK_FREE = new RegExp(`\\b(?:${VERB})\\b[^.!?\\n]{0,30}\\b(?:gratuit[ao]s?|gratis|modo normal|chatgpt|gemma)\\b|\\bmodo (?:normal|gratuito)\\b`);

/** Pedem raciocínio mesmo quando falam da agenda ou da casa. */
const ANALYSIS = words("analis[ae](?:r|s|ndo)?", "analises", "compar[ae]r?", "comparacao", "comparativo", "avali[ae]r?", "avaliacao");

/** Pedidos que são quase sempre raciocínio, salvo nos casos do dia a dia. */
const REASONING = words(
  "pros e contras", "vantagens e desvantagens", "passo a passo", "raciocin\\w+", "a fundo", "aprofund\\w+", "detalhad\\w+", "em detalhe",
  "estrategias?", "simul(?:a|e|ar|acao)", "projec(?:ao|oes)", "projecao", "viabilidade", "otimiz\\w+", "refator\\w+", "refactor\\w+",
  "depur\\w+", "debug", "demonstr[ae]r?", "diagnostic\\w+", "investig(?:a|ue|ar)", "program(?:ar|a-me|e-me) (?:um|uma)", "arquitetura",
  "compensa", "vale a pena", "a longo prazo", "pens[ae] bem", "riscos?", "investimentos?", "equac(?:ao|oes)", "teoria", "automatiz\\w+", "interpret[ae]r?",
  "resolv[ae] (?:est\\w+|o problema|o exercicio)", "expli\\w+ (?:os passos|porque|por que|com exemplos|como funciona)", "revisao", "critic[ae]r?", "argument\\w+", "propo[ern]\\w*", "explica a diferenca", "porque e que as? minhas?", "quanto preciso de", "exercicios?", "licao", "trabalho de casa", "dever de casa",
  "decid\\w+", "prepar[ae]-me para", "contabilidade", "dieta", "erros?",
  // Verbos que pedem trabalho seja qual for o objeto.
  "elabor[ae]r?", "desenh[ae]r?", "desenvolv[ae]r?", "constro\\w+", "constru\\w+", "projet[ae]r?", "plane[ij]\\w+", "mont[ae]r?", "redij[ao]", "redig\\w+",
  "(?<!se )(?:re)?escrev[ae]r?", "reescrev\\w+", "revis[ae]r?", "implement[ae]r?", "estrutur[ae]r?", "refa(?:z|ca|zer)", "estud[ae]r?", "estim(?:a|ativa)", "parecer sobre", "irs", "impostos?",
  // "Cria um..." é trabalho, salvo os casos da casa e da agenda, vistos antes.
  "(?:cri[ae]r?|faz(?:er|-me)?|faca|ger[ae]r?|prepar[ae]r?)(?:-me)? (?:um|uma|uns|umas)", "faz(?:er)? a planta",
);

const MAKE = words(
  "cri[ae]r?", "criar?-\\w+", "crie-\\w+", "faz(?:er|-me)?", "fac[ao]", "faca-\\w+", "mont[ae]r?", "elabor[ae]r?", "escrev[ae]r?", "escrever", "desenh[ae]r?",
  "prepar[ae]r?", "desenvolv[ae]r?", "desenvolver", "program[ae]r?", "constroi", "construa", "construir", "ger[ae]r?", "projet[ae]r?",
  "plane[ij]a?[ae]?r?", "planeie", "estrutur[ae]r?", "corrig[ae]r?", "corrija", "corrige", "implement[ae]r?", "preciso de", "quero", "queria", "gostaria de",
  "melhor[ae]r?", "consert[ae]r?", "arranj[ae]r?", "convert[ae]r?", "converte", "transform[ae]r?", "da-me", "me de", "de-me", "ve", "veja", "rev[ei]", "reve[jr]a?", "revis[ae]r?", "ajud[ae]r?", "ajuda-me", "traduz(?:a|ir)?",
  "mostr[ae]r?", "consegues", "consegue", "pode(?:s|ria)?", "complet[ae]r?", "acab[ae]r?", "organiz[ae]r?",
);
const WORK = words(
  "planilhas?", "folhas? de calculo", "excel", "tabelas?", "formulas?(?! (?:1|um)\\b)", "graficos?", "dashboards?", "esquemas?", "diagramas?", "fluxogramas?", "organogramas?",
  "mapas? (?:mental|mentais|conceptual|conceitual)", "aplicac(?:ao|oes)", "aplicativos?", "apps?", "sites?", "websites?", "paginas? web", "landing page",
  "(?:um|uns|o|este|esse|meu) programas?(?! d[aeo]\\b)", "scripts?", "codigos?", "funcao", "funcoes", "api", "base de dados", "bases de dados", "banco de dados", "sql", "algoritmos?", "bots?",
  "relatorios?", "apresentac(?:ao|oes)", "slides?", "powerpoint", "planos? (?!pro\\b)", "orcamentos?", "propostas?", "contratos?", "curriculos?", "cv", "ensaios?",
  "artigos?", "cronogramas?", "guiao", "roteiros?", "tese", "resumo d[oae]s?", "cursos?", "manual", "documentac?ao", "modelos? financeiros?", "wireframes?", "prototipos?", "jogos? d[aeo]", "um jogo", "documentos?", "textos?", "ficheiros?", "arquivos?", "dados",
);

/** Casa, agenda, horas, tempo e conversa: resposta curta, mesmo a meio de um trabalho. */
const EVERYDAY = words(
  "luz(?:es)?", "lampadas?", "estores?", "persianas?", "cortinas?", "aquecimento", "aquecedor", "termostato", "ar condicionado", "tomadas?", "garagem",
  "televisao", "tv", "aspirador", "maquina de (?:cafe|lavar)", "musica", "volume",
  "agenda", "calendario", "compromissos?", "lembretes?", "lembr[ae]-(?:me|te)", "me lembr[ae]", "lembr[ae] de", "alarmes?", "despertador", "temporizador", "timer", "reuniao", "reunioes", "consulta(?! sql)",
  "que horas", "que dia", "meteorologia", "previsao do tempo", "vai chover", "chove", "temperatura", "lista de compras", "mensage(?:m|ns)", "sms", "whatsapp", "e-?mails?", "notas?", "eventos?", "marcac(?:ao|oes)", "listas?", "chamadas?", "pergunta", "cafe", "cha", "pausa", "piada",
);
const SMALL_TALK = /^\W*(?:ola|oi|ei|bom dia|boa tarde|boa noite|tudo bem|obrigad[oa]|valeu|ate logo|ate amanha|adeus|tchau)\b[^?]{0,40}\??\W*$/;

/** Um texto deste tamanho quase nunca é um pedido simples. */
const LONG = 1200;

export function classify(message: string): Kind {
  const text = normalize(message);
  if (ASK_FREE.test(text)) return "free";
  if (ASK_PRO.test(text)) return "complex";
  if (message.length > LONG || message.includes("```")) return "complex";
  if (ANALYSIS.test(text) || (MAKE.test(text) && WORK.test(text))) return "complex";
  if (EVERYDAY.test(text) || SMALL_TALK.test(text)) return "everyday";
  if (REASONING.test(text)) return "complex";
  return "sticky";
}
