import type { Alert } from "@astro/openclaw-agenda/bridge";
import type { DeliveryNews, Ended, Improvement, News } from "./store.ts";

const one = (p: Improvement) => [
  `**${p.number}. ${p.title}**`,
  `**O que há de novo:** ${p.news}`,
  `**O que muda para você:** ${p.benefit}`,
  `**O que eu mudaria:** ${p.change}`,
  `**Riscos:** ${p.risk}`,
  `**Fontes:** ${p.sources.join(" , ")}`,
].join("\n\n");

/** O que a pessoa lê. */
export function bodyOf({ note, proposals }: News): string {
  if (proposals.length === 0) return `🛠️ **Novidades para o ASTRO**\n\n${note}`;
  const n = proposals[0]!.number;
  return [
    "🛠️ **Novidades para o ASTRO**",
    proposals.length === 1 ? "Encontrei uma melhoria que pode valer a pena:" : `Encontrei ${proposals.length} melhorias que podem valer a pena:`,
    ...proposals.map(one),
    `Você decide. Diga, por exemplo, “aprova a ${n}”, “aprova a ${n}, mas só no PC” ou “recusa a ${n}”. Nada muda no ASTRO sem o seu sim.`,
  ].join("\n\n");
}

export function deliveryOf({ number, title, state, url, note, asked }: DeliveryNews): string {
  if (state === "sent" && asked) {
    return `🛠️ **${title}:** o Claude já está trabalhando nessa função, a melhoria ${number}. Pode acompanhar em ${url}. Costuma levar horas: precisa ser escrita, testada, revista e instalada. Quando eu souber fazer, aviso.`;
  }
  return state === "sent"
    ? `🛠️ **Melhoria ${number}, ${title}:** entreguei ao Claude, que vai escrever e testar o código. Pode acompanhar em ${url}. No fim ele deixa uma proposta de alteração no GitHub, ou explica nesse endereço por que não vale a pena. Eu só mudo numa atualização.`
    : `🛠️ **Melhoria ${number}, ${title}:** não consegui entregar ao Claude: ${note}. Continua na lista. Para eu tentar outra vez, diga “aprova de novo a ${number}”.`;
}

/** Foi ele que a pediu, e ficou feita. */
export const learned = (ended: readonly Ended[]) => ended.filter(({ status, words }) => status === "done" && words !== null);

/** O que acabou com a atualização. */
export function endedOf(ended: readonly Ended[]): string {
  const mine = learned(ended);
  const others = ended.filter((one) => !mine.includes(one));
  return [
    ...mine.map(({ title, outcome, words }) => `🛠️ **Já aprendi: ${title}.** ${outcome}\n\nO senhor tinha pedido: “${words!.replace(/\s+/g, " ")}”.`),
    ...(mine.length ? [mine.length === 1 ? "Quer que eu faça agora?" : "Quer que eu faça alguma delas agora?"] : []),
    ...(others.length ? ["🛠️ **Melhorias resolvidas**", ...others.map(({ number, title, outcome }) => `**${number}. ${title}:** ${outcome}`)] : []),
  ].join("\n\n");
}

export function learnedAlert(ended: readonly Ended[], sessionKey: string): Alert | undefined {
  const mine = learned(ended);
  if (mine.length === 0) return undefined;
  const titles = mine.map(({ title }) => title).join("; ");
  return { title: "Já aprendi o que pediu", text: titles, spoken: `Senhor, já aprendi o que me pediu: ${titles}. Quer que eu faça agora?`, sessionKey };
}

const COUNTS = ["", "Há uma melhoria", "Há duas melhorias", "Há três melhorias", "Há quatro melhorias", "Há cinco melhorias"];
/** A lista, dita sem o modelo: ele já a inventou. */
export function listOf(open: readonly Improvement[]): string {
  const waiting = open.filter(({ status }) => status === "proposed");
  const building = open.filter(({ status }) => status === "approved");
  const built = building.length ? [`${waiting.length ? "Já aprovadas" : "Aprovadas"}, e por construir: ${building.map(({ number, title }) => `${number}, ${title}`).join("; ")}.`] : [];
  if (waiting.length === 0) return ["Não há nenhuma melhoria à espera da sua decisão. Se quiser, procuro novidades agora.", ...built].join("\n\n");
  return [
    `${COUNTS[waiting.length] ?? `Há ${waiting.length} melhorias`} à espera da sua decisão:`,
    ...waiting.map(({ number, title, benefit, asked }) => `**${number}. ${title}.** ${asked ? "Foi você que pediu." : benefit}`),
    `Diga, por exemplo, “aprova a ${waiting[0]!.number}” ou “recusa a ${waiting[0]!.number}”.`,
    ...built,
  ].join("\n\n");
}

export function alertOf({ proposals }: News, sessionKey: string): Alert | undefined {
  if (proposals.length === 0) return undefined;
  const titles = proposals.map((p) => p.title).join("; ");
  const found = proposals.length === 1 ? "uma melhoria" : `${proposals.length} melhorias`;
  return { title: "Novidades para o ASTRO", text: titles, spoken: `Encontrei ${found} para o ASTRO: ${titles}. A explicação está na conversa.`, sessionKey };
}
