/** Autorizar em voz alta o envio de um e-mail: o que se lê antes, e o que conta como resposta. Ver docs/adr/0026-autorizar-por-voz.md. */
import { flatten, Sentences } from "./words.ts";

export const MAIL = "astro_mail_send";
/** Acima disto, ouvir o e-mail todo demora mais do que o ler: autoriza-se no ecrã. */
const LONGEST = 600;
const FIELDS = new Set(["to", "cc", "subject", "body", "reply_to"]);
const ADDRESS = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/;
/** O que a voz salta: código e tabelas. */
const UNREAD = /```|^\s*\|/m;

const SIGNS: Readonly<Record<string, string>> = { "@": " arroba ", ".": " ponto ", "-": " hífen ", _: " sublinhado ", "+": " mais " };
const sayAddress = (address: string) => address.replace(/[@._+-]/g, (sign) => SIGNS[sign]!);
/** A voz diz só "link". Aqui tem de se ouvir para onde vai, mesmo quando o texto tem outro nome por cima. */
const sayLinks = (text: string) => text.replaceAll("](", "] (").replace(/https?:\/\/([^\s/?#)]+)[^\s)]*/gi, (_, host: string) => `link para ${sayAddress(host)}`);

/** O pedido inteiro, em frases. Sem nada, não se consegue ler todo em voz alta, e só se autoriza no ecrã. */
export function readAloud(description: string): string[] | undefined {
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
    // Sem o nome nem as palavras que autorizam: o som das colunas volta pelo microfone.
    "É só isso. Posso? Me chame pelo nome e responda.",
  ];
}

const SEND = /^(?:(?:sim|ok|isso|certo) )?(?:(?:pode|podes) )?(?:envi(?:ar|a|e)|mand(?:ar|a|e)|confirm(?:ar|o|a|ado)|autoriz(?:ar|o|a|ado))(?: (?:sim|o e ?mail|esse e ?mail|agora|ja|por favor))*$/;
const YES = /^(?:sim|pode|podes|pode sim|sim pode|ok|isso|claro)$/;
const REFUSE = /^(?:nao|cancela|cancelar|cancele|recuso|recusar|nao (?:pode )?(?:envi(?:ar|a|e|es)|mand(?:ar|a|e|es)|autorizo|confirmo)|(?:cancela|cancelar|cancele) (?:o )?(?:envio|e ?mail))$/;

/**
 * O que se respondeu, já sem o nome. Só conta a frase inteira: "envia e muda o assunto" é outro pedido.
 * `unclear`: um "sim" curto, sem certeza de que era para o ASTRO.
 */
export function decision(request: string, certain: boolean): "send" | "refuse" | "unclear" | undefined {
  const said = flatten(request);
  if (REFUSE.test(said)) return "refuse";
  if (SEND.test(said)) return "send";
  if (YES.test(said)) return certain ? "send" : "unclear";
  return undefined;
}
