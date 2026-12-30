/** Autorizar em voz alta: o que se lê antes, e o que conta como resposta. Ver docs/adr/0026-autorizar-por-voz.md e 0048-eu-autorizo.md. */
import { APPROVALS, details } from "../words.ts";
import { flatten, Sentences } from "./words.ts";

export const MAIL = "astro_mail_send";
/** Acima disto, ouvir tudo demora mais do que o ler: autoriza-se no ecrã. */
const LONGEST = 600;
const FIELDS = new Set(["to", "cc", "subject", "body", "reply_to"]);
const ADDRESS = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/;
/** O que a voz salta: código e tabelas. */
const UNREAD = /```|^\s*\|/m;

const SIGNS: Readonly<Record<string, string>> = { "@": " arroba ", ".": " ponto ", "-": " hífen ", _: " sublinhado ", "+": " mais " };
const sayAddress = (address: string) => address.replace(/[@._+-]/g, (sign) => SIGNS[sign]!);
/** A voz diz só "link". Aqui tem de se ouvir para onde vai, mesmo quando o texto tem outro nome por cima. */
const sayLinks = (text: string) => text.replaceAll("](", "] (").replace(/https?:\/\/([^\s/?#)]+)[^\s)]*/gi, (_, host: string) => `link para ${sayAddress(host)}`);

/** Quem se aproxima do fim destas palavras não ouve nenhuma que decida: o som das colunas volta pelo microfone. */
const ASK = "Você autoriza ou recusa este pedido?";

/** O que se pede, numa pergunta curta. */
export const titleOf = (toolName: string | null): string | undefined => APPROVALS[toolName ?? ""];

/** O pedido inteiro, em frases. Sem nada, não se consegue ler todo em voz alta, e só se autoriza no ecrã. */
export function readAloud(toolName: string | null, description: string): string[] | undefined {
  return toolName === MAIL ? readMail(description) : readOther(toolName, description);
}

const DATE = /\b(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g;
const sayValue = (value: string) => value === "true" ? "sim" : value === "false" ? "não"
  : sayLinks(value).replace(DATE, (_, year: string, month: string, day: string, time?: string) => `${day}/${month}/${year}${time ? ` às ${time}` : ""}`);

function readOther(toolName: string | null, description: string): string[] | undefined {
  const title = titleOf(toolName);
  if (!title) return undefined;
  const parts = details(description);
  // Um pedido cortado, ou com uma lista por traduzir, não se percebe de ouvido.
  if (parts.some(([name, value]) => !name || /^[{[]/.test(value) || UNREAD.test(value))) return undefined;
  if (parts.reduce((total, [, value]) => total + value.length, 0) > LONGEST) return undefined;
  return [title, ...parts.map(([name, value]) => `${name[0]!.toUpperCase()}${name.slice(1)}: ${sayValue(value).trim() || "vazio"}.`.replace(/([.!?])\.$/, "$1")), ASK];
}

function readMail(description: string): string[] | undefined {
  let mail: Record<string, unknown>;
  try { mail = JSON.parse(description) as Record<string, unknown>; } catch { return undefined; }
  if (typeof mail !== "object" || mail === null || Object.keys(mail).some((name) => !FIELDS.has(name))) return undefined;
  const { to, cc = [], subject, body } = mail;
  const valid = (list: unknown): list is string[] => Array.isArray(list) && list.every((one) => typeof one === "string" && ADDRESS.test(one));
  if (!valid(to) || !to.length || !valid(cc) || typeof subject !== "string" || typeof body !== "string") return undefined;
  if (body.length > LONGEST || UNREAD.test(body) || UNREAD.test(subject)) return undefined;
  const people = (list: readonly string[]) => list.map(sayAddress).join(", e ");
  const sentences = new Sentences();
  return [
    `Vou ler o e-mail. Para ${people(to)}.`,
    ...(cc.length ? [`Com cópia para ${people(cc)}.`] : []),
    `Assunto: ${sayLinks(subject) || "vazio"}.`,
    ...sentences.push(sayLinks(body)), ...sentences.end(),
    ASK,
  ];
}

/** O que vale para qualquer pedido, com ou sem "eu". */
const ALLOW = /^(?:(?:sim|ok|isso|certo|entao) )*(?:eu )?(?:(?:pode|podes) )?(?:autoriz(?:ar|o|a|ado|ada)|aprov(?:ar|o|a|ado|ada)|confirm(?:ar|o|a|ado))(?: (?:sim|isso|isto|(?:o|esse|este) (?:pedido|envio|e ?mail)|agora|ja|por favor|astro))*$/;
const DO = /^(?:(?:sim|ok|isso|certo) )?(?:pode|podes) (?:fazer|faze lo|avancar)(?: (?:sim|isso|isto|agora|ja|por favor))*$/;
const SEND = /^(?:(?:sim|ok|isso|certo) )?(?:(?:pode|podes) )?(?:envi(?:ar|a|e)|mand(?:ar|a|e))(?: (?:sim|o e ?mail|esse e ?mail|agora|ja|por favor))*$/;
const YES = /^(?:sim|pode|podes|pode sim|sim pode|ok|isso|claro)$/;
const DENY = /^(?:nao (?=eu |nao ))?(?:eu )?(?:recus(?:o|ar|ado|ada)|(?:nao|nem) (?:(?:pode|podes) )?(?:autoriz(?:o|ar|a|e)|aprov(?:o|ar|a|e)|confirm(?:o|ar|a|e)))(?: (?:nao|isso|isto|(?:o|esse|este) pedido|(?:o|esse) e ?mail|agora|por favor|astro))*$/;
const REFUSE = /^(?:nao|nao (?:pode|podes|faz|faca|fazer|quero)|cancela|cancelar|cancele|nao (?:(?:pode|podes) )?(?:envi(?:ar|a|e|es)|mand(?:ar|a|e|es))|(?:cancela|cancelar|cancele) (?:(?:o|esse|este) )?(?:envio|e ?mail|pedido|isso))$/;

/** Disse-o por estas palavras: "eu autorizo", "eu recuso". Não são um pedido novo, e não podem deitar fora o que está a ser feito. */
export function isVerdict(request: string): boolean {
  const said = flatten(request);
  return /autoriz|recus/.test(said) && (ALLOW.test(said) || DENY.test(said));
}

/**
 * O que se respondeu, já sem o nome. Só conta a frase inteira: "envia e muda o assunto" é outro pedido.
 * `unclear`: um "sim" curto, sem certeza de que era para o ASTRO. "Pode enviar" só serve para um e-mail.
 */
export function decision(request: string, certain: boolean, toolName: string | null = MAIL): "allow" | "refuse" | "unclear" | undefined {
  const said = flatten(request);
  if (REFUSE.test(said) || DENY.test(said)) return "refuse";
  if (ALLOW.test(said) || DO.test(said) || toolName === MAIL && SEND.test(said)) return "allow";
  if (YES.test(said)) return certain ? "allow" : "unclear";
  return undefined;
}

const PENDING = /\b(?:autorizar|autorizacao|autorizacoes|aprovar|aprovacao|aprovacoes|pendentes?|(?:a|por) autorizar)\b/;
const ASKING = /^(?:e |entao |agora )?(?:tem|tenho|ha|existe|existem|falta|ficou|ficaram|quais|qual|quantos|quantas|o que|que|algum|alguma|mostra|mostre|le|leia|diz|diga|quero ver)\b/;
/** Só estas palavras: "tem algum e-mail para aprovar o orçamento?" é uma pergunta para o modelo. */
const ONLY = new Set(("e entao agora tem tenho ha existe existem falta faltam faltando ficou ficaram quais qual quantos quantas o a os as que algo alguma algum algumas alguns coisa coisas mais ainda "
  + "mostra mostre me le leia diz diga quero ver para pra eu mim por de da do das dos meu minha meus minhas sua suas seu seus esta estao sao "
  + "pedido pedidos autorizar autorizacao autorizacoes aprovar aprovacao aprovacoes pendente pendentes espera a espera esperando precisa precisam precisando voce ai aqui hoje aberto abertos").split(" "));
/** "Tem algo para eu autorizar?" Responde a página, que é quem sabe. */
export function asksPending(request: string): boolean {
  const said = flatten(request);
  return PENDING.test(said) && ASKING.test(said) && said.split(" ").every((word) => ONLY.has(word));
}
