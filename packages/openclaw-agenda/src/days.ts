/** O dia de que fala uma pergunta curta, para lhe responder sem o modelo. */
export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** O que pode vir antes e depois da pergunta sem lhe mudar o sentido. */
export const START = "(?:e )?(?:(?:ei |oi |ola )?astro )?(?:e )?(?:por favor )?(?:me (?:diz|diga|fala|fale) |(?:voce )?(?:sabe|pode (?:me )?dizer) (?:se )?)?";
export const END = "(?: (?:astro|por favor|ai))*";
const NAMES = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
export const WHEN = `(?:(?:para |pra |de |do |da |no |na )?(?:hoje|amanha|depois de amanha|(?:${NAMES.join("|")})(?: feira)?))`;
const FOLLOW = new RegExp(`^(?:astro )?e (${WHEN})${END}$`);

/** "E amanhã?", depois de outra pergunta do mesmo género. */
export const followIn = (message: string): string | undefined => FOLLOW.exec(plain(message))?.[1];

export interface DayAsked {
  /** AAAA-MM-DD */
  readonly date: string;
  /** Como se diz: "hoje", "amanhã", "na sexta". */
  readonly name: string;
  readonly ahead: number;
}

/** Nada, se não for claro que dia é: fica para o modelo. */
export function dayOf(when: string, zone: string, now = Date.now()): DayAsked | undefined {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const of = (type: string) => parts.find((part) => part.type === type)!.value;
  const today = new Date(`${of("year")}-${of("month")}-${of("day")}T00:00:00Z`);
  // Quem ainda está acordado de madrugada pode chamar "amanhã" ao dia que já começou.
  if (Number(of("hour")) < 4 && when.includes("amanha")) return undefined;
  const named = NAMES.findIndex((name) => when.includes(name));
  const ahead = named >= 0 ? (named - today.getUTCDay() + 7) % 7 : when.includes("depois de") ? 2 : when.includes("amanha") ? 1 : 0;
  // Numa sexta, "na sexta" pode ser hoje ou daqui a uma semana.
  if (named >= 0 && ahead === 0) return undefined;
  const date = new Date(today.getTime() + ahead * 86_400_000).toISOString().slice(0, 10);
  const name = named < 0 ? ["hoje", "amanhã", "depois de amanhã"][ahead]! : named === 0 || named === 6 ? ["no domingo", "no sábado"][named / 6]! : `na ${["", "segunda", "terça", "quarta", "quinta", "sexta"][named]}`;
  return { date, name, ahead };
}

export const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
