/** Dizer as horas e o dia sem chamar o modelo, que demora segundos a responder o que o relógio já sabe. */
const START = "(?:e )?(?:(?:ei |oi )?astro )?(?:e )?(?:por favor )?(?:me (?:diz|diga|fala) |(?:voce )?(?:sabe|pode (?:me )?dizer) )?";
const END = "(?: (?:agora|astro|por favor|ai))*";
const TIME = new RegExp(`^${START}(?:que horas? (?:sao|e|tem)|quantas horas(?: sao)?|as horas|que horas)${END}$`);
const DAY = new RegExp(`^${START}(?:que dia (?:e|da semana e)(?: hoje)?|hoje e que dia|qual (?:e )?a data(?: de hoje)?|que dia e hoje)${END}$`);

/** Como a transcrição escreve às vezes "que horas são", dito depressa. Só conta se for a mensagem inteira. */
const MISHEARD = /^(?:astro )?(?:(?:que|qual|qui|a) )?(?:oras? (?:sao|e)|oracao|oracoes|coracao|horas? sao|oras sao|horacao|horacio)(?: astro)?$/;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const kind = (message: string) => {
  if (message.length > 60) return undefined;
  const said = plain(message);
  return TIME.test(said) || MISHEARD.test(said) ? "time" : DAY.test(said) ? "day" : undefined;
};

/** A resposta, se a mensagem só pergunta isso. O resto é com o modelo. */
export function clockReply(message: string, zone: string, now = new Date()): string | undefined {
  const asked = kind(message);
  if (asked === "day") return `Hoje é ${new Intl.DateTimeFormat("pt-BR", { timeZone: zone, weekday: "long", day: "numeric", month: "long" }).format(now)}.`;
  if (asked !== "time") return undefined;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).formatToParts(now);
  const [hour, minute] = ["hour", "minute"].map((type) => parts.find((part) => part.type === type)!.value);
  return `${Number(hour) === 1 ? "É" : "São"} ${Number(hour)}h${minute === "00" ? "" : minute}.`;
}

/** O OpenClaw esconde do modelo as respostas que não são dele. Diz-se-lhe que a última pergunta já teve uma. */
export function clockNote(messages: readonly unknown[]): string | undefined {
  const { role, content } = (messages.at(-1) ?? {}) as { role?: string; content?: unknown };
  if (role !== "user") return undefined;
  const texts = typeof content === "string" ? [content] : Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? "") : [];
  return texts.some((text) => kind(text.split("\n").at(-1)!)) ? "Antes desta mensagem perguntaram as horas ou o dia, e você já respondeu. Não repita." : undefined;
}
