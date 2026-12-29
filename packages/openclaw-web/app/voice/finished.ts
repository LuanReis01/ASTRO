import { flatten, isNoise } from "./words.ts";

/** Palavras que pedem outra a seguir: ninguém acaba uma frase nelas. */
const LINKS = new Set(("a o as os um uma uns umas ao aos de do da dos das em no na nos nas num numa por pelo pela pelos pelas para pra pro com sem sob sobre ate entre desde contra "
  + "e ou mas nem que se quando onde porque como cujo cuja meu minha meus minhas seu sua seus suas teu tua nosso nossa este esta esse essa aquele aquela "
  + "qual quais mais menos muito muita tao cada qualquer algum alguma eu ele ela eles elas voce voces nos quero queria preciso vou vai gostaria dizendo dizer falando chamado chamada tipo").split(" "));
/** Destas, as que também podem acabar uma pergunta ou uma resposta curta: "e você?", "quero", "é isso que eu preciso". */
const ALSO_LAST = new Set("mais menos muito esta esse essa este aquele aquela ela ele eles elas voce voces eu quero preciso vou vai qual quais onde quando como porque".split(" "));
const WHEN = "(?:(?:hoje|amanha|depois de amanha|logo|mais tarde|de manha|a tarde|a noite|agora|na? (?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?: feira)?|(?:as|daqui a) [\\p{L}\\p{N}]+(?: (?:horas?|minutos?|e meia))?) ?)*";
/** Pedidos a que ainda falta o principal: lembrar de quê, dizer o quê no e-mail. */
const OPEN = new RegExp(`^(?:(?:oi|ola|ei|o) )?(?:astro )?(?:(?:por favor|pode|voce pode) )?(?:`
  + `(?:me )?(?:lembra|lembre|lembrar|avisa|avise|avisar)(?: me)? ?${WHEN}|(?:cria|crie|poe|marca|marque|faz|faca) (?:um|uma) (?:lembrete|aviso|evento|compromisso|alarme|rotina) ?(?:para |pra )?${WHEN}`
  + `|(?:manda|mande|envia|envie|escreve|escreva)(?: me)?(?: (?:um|uma))? (?:e ?mail|mensagem)(?: (?:para|pra|pro|ao|a) (?:o |a )?[\\p{L}]+)?`
  + `|(?:abre|abra|fecha|feche|liga|ligue|desliga|desligue|acende|acenda|apaga|apague|toca|toque|pesquisa|pesquise|procura|procure|muda|mude|poe|ponha|aumenta|baixa))$`, "u");

/**
 * Pelo que se transcreveu até à pausa, a pessoa acabou de falar? O reconhecimento ajuda: escreve reticências,
 * ou não põe ponto, quando a voz ficou no ar. Ver docs/adr/0040-ouvir-enquanto-fala.md.
 */
export function isFinished(heard: string): boolean {
  const text = heard.trim();
  // Um ruído não tem continuação por que esperar.
  if (isNoise(text)) return true;
  if (!/[.?!]["”»)]*$/u.test(text) || /(?:\.\.|…)$/u.test(text)) return false;
  const plain = flatten(text);
  if (OPEN.test(plain)) return false;
  // "Em" e "melhor" no ar saem assim: "Vai chover amanhã, hein?", "Me fala qual é o melhor."
  if (/ hein$| qual (?:e|foi) [oa] (?:melhor|pior|maior|menor|mais \p{L}+)$/u.test(plain)) return false;
  const words = plain.split(" ");
  const last = words.at(-1)!;
  // "Hum..." e "é..." a meio de um pedido são tempo para pensar.
  if (words.length > 1 && isNoise(last) && last !== "e") return false;
  if (!LINKS.has(last)) return true;
  return ALSO_LAST.has(last) && (/\?$/.test(text) || words.length < 3 && !["esta", "este", "esse", "essa"].includes(last)) || words.length === 1 && last === "e";
}

/** Um pedido curto ou uma pergunta não costumam ter outra frase a seguir. Quem conta uma coisa comprida respira entre frases. */
const BRIEF = 14;

/** A frase ficou no ar: dá tempo para pensar no resto. */
export const HANGING = 1.6;
/** Uma frase inteira, a que ainda se pode juntar outra. */
export const PAUSED = 0.8;
export const ENDED = 0.4;

/** Quanto silêncio, em segundos, é preciso para dar por acabado o que se ouviu até aqui. */
export function patience(heard: string): number {
  if (!isFinished(heard)) return HANGING;
  return /\?["”»)]*$/u.test(heard.trim()) || flatten(heard).split(" ").length <= BRIEF ? ENDED : PAUSED;
}

/** Junta o que se transcreveu em partes. O ponto e a maiúscula que o reconhecimento pôs em cada pausa não são da pessoa. */
export function joinParts(parts: readonly string[]): string {
  const said = parts.map((part) => part.trim()).filter((part) => !isNoise(part));
  return said.map((part, i) => {
    const text = i && !/[?!]$/.test(said[i - 1]!) && LINKS.has(flatten(part).split(" ")[0]!) ? part[0]!.toLowerCase() + part.slice(1) : part;
    return i === said.length - 1 ? text : text.replace(/[.…,;]+$/u, "");
  }).join(" ");
}
