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
  "artigos?", "cronogramas?", "guiao", "roteiros?", "tese", "resumo d[oae]s?", "cursos?", "manual", "documentac?ao", "modelos? financeiros?", "wireframes?", "prototipos?", "jogos? d[aeo]", "um jogo", "documentos?", "textos?", "ficheiros?", "arquivos?",
  // Os dados de uma pessoa são assunto de conversa, e não um trabalho sobre dados.
  "dados(?! (?:bancarios|pessoais|moveis|de (?:acesso|pagamento|login)|d[oae] (?:meu |minha )?(?:cartao|conta|banco)))",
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

/** Perguntas que se entendem sozinhas. "Como fica com 5%?" ou "e o segundo?" não: dependem do que se disse antes. */
const QUESTION = /^(?:astro[,.]? )?(?:quem|qual|quais|quando|onde|quant[oa]s?|(?:o )?que|como (?:esta|estao|se)|em que)\b/;
/** Apontam para o trabalho em curso. */
const POINTS_BACK = /\b(?:iss?t?o|n?d?ess[ea]s?|n?d?est[ea]s?|n?d?aquel[ea]s?|n?d?aquilo|del[ea]s?|nel[ea]s?|el[ea]s?|ambos|mais|menos|melhor|pior|outr[oa]s?|primeir[oa]s?|segund[oa]s?|terceir[oa]s?|ultim[oa]s?|anterior|acima|resto|opc(?:ao|oes)|colunas?|linhas?|fic(?:a|am|ou|aria|ava)|seria|falta(?:m|va)?|recomend\w+|sugere\w*|achas?|resultados?|total|(?:tem|pesa|custa|e) [oa]s? d[aeo]s?)\b/;
const topics = (text: string) => new Set((normalize(text).match(/[a-z]{5,}/g) ?? []).map((word) => word.slice(0, 5)));

/**
 * Uma pergunta sem nada a ver com o trabalho que se estava a fazer, como as notícias a meio de uma comparação.
 * Na dúvida diz que não, e a conversa continua no Pro.
 */
export function unrelated(message: string, job: string): boolean {
  const text = normalize(message).trim();
  // Sem o acento, o verbo "está" parecia "esta".
  if (!QUESTION.test(text) || POINTS_BACK.test(normalize(message.normalize("NFC").replace(/está/gi, "")))) return false;
  const known = topics(job);
  const asked = [...topics(text)].filter((topic) => !["quant", "quais", "quand"].includes(topic));
  return asked.length > 0 && !asked.some((topic) => known.has(topic));
}

const ONE = String.raw`\d+(?:[.,:h]\d+)*|\b(?:dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dezasseis|dezesseis|dezassete|dezessete|dezoito|dezanove|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|(?<!por )cento|duzentos|trezentos|quatrocentos|quinhentos|mil|metade|dobro|triplo)\b`;
/** "Vinte e cinco" e "150 mil" são um número só. */
const NUMBERS = `(?:${ONE})(?:(?: e)? (?:${ONE}))*`;
const NUMBER = new RegExp(NUMBERS, "g");
/** A pergunta pede um valor. As horas não entram: nessas, o gratuito acertou sempre. */
const ASKS_AMOUNT = /\b(?:quant[oa]s?|qual (?:e|foi|fica|sera|era) (?:o|a) (?:minha |meu )?(?:total|preco|valor|resultado|media|soma|diferenca|troco))\b/;
/** O modelo vê pedaços de palavras, e não letras. */
const LETTERS = /\bquant[oa]s (?:letras?|silabas|vogais|consoantes|vezes aparece)\b/;
/** Pedem para fazer, e não para calcular. */
const ACTS = /\b(?:lembr\w+|avis\w+|marc(?!o\b)\w+|agend\w+|acend\w+|apag\w+|lig(?:a|ue|ar)|deslig\w+|poe|ponha|coloc\w+|abr(?:e|a|ir)|fech\w+|mand[ae]r?|envi\w+|cancel\w+|anot\w+|guard\w+|segu(?:e|ir)|toc(?:a|ar|que)|baix\w+|aument\w+|pesquis\w+|vigi\w+)\b/;
/** Diz que a resposta de antes está errada. "Não era isso" é para desfazer, e fica de fora. */
const UNHAPPY = /^(?:nao[,.]? |astro[,.]? |mas |olha[,.]? )*(?:(?:isso |a (?:resposta|conta) )?(?:esta|ta|ficou) (?:tudo )?(?:errad[oa]|mal)|(?:isso )?nao (?:esta|ta) (?:certo|certa|bem|correto|correta)|(?:voce |tu )?(?:se |te )?(?:enganou|enganaste|errou|erraste)(?:-(?:se|te))?|nao e isso|(?:voce )?nao (?:me )?(?:entendeu|percebeu|percebeste|entendeste|respondeu|respondeste)|(?:voce )?(?:tem|tens) (?:a )?certeza|tenta (?:outra vez|de novo)|pensa (?:melhor|outra vez|de novo)|(?:faz|refaz) a conta)\b/;

/** Com um ou dois números, e nas contas com datas, o gratuito acerta. A partir daqui começa a errar somas. */
const MANY_NUMBERS = 3;

/**
 * Perguntas que o modelo gratuito erra e o Sonnet acerta, medidas com os dois (docs/adr/0010-modelos-de-ia.md):
 * contas com três ou mais números, contar letras, e quando a pessoa diz que a resposta está errada.
 */
export function stumbles(message: string): boolean {
  const text = normalize(message).trim();
  if (text === "" || message.length > LONG || ASK_FREE.test(text)) return false;
  if (text.length <= 120 && UNHAPPY.test(text)) return true;
  if (ACTS.test(text)) return false;
  return LETTERS.test(text) || (text.match(NUMBER)?.length ?? 0) >= MANY_NUMBERS && ASKS_AMOUNT.test(text);
}
