import type { Research } from "./researches.ts";

const DOING = { research: "a pesquisa", document: "a leitura dos documentos", debate: "a discussão", plan: "o plano", code: "o programa" } as const;
/** "a pesquisa sobre aspiradores" */
export const nameOf = ({ kind, title, state }: Research): string =>
  kind === "errand" && state.errand ? `${DOING[state.errand.tool]} ${state.errand.tool === "code" ? `“${title}”` : `sobre ${title}`}` : `${kind === "work" ? "o trabalho" : "a pesquisa"} sobre ${title}`;

const since = (seconds: number) => {
  if (seconds < 10) return "acaba de começar";
  if (seconds < 55) return `continua: comecei há ${Math.round(seconds / 10) * 10} segundos`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `continua: comecei há ${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
};
const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** Em que ponto está cada trabalho, como se diz numa conversa. */
export function progressReply(works: readonly Research[], paused: string | undefined, now = Date.now()): string {
  return works.map((one) => {
    const name = capital(nameOf(one));
    const { questions = [], asked = 0, findings = [], steps = [], draft } = one.state;
    if (one.held) return `${name} está em pausa.`;
    if (one.status === "waiting") return one.failures ? `${name} está à espera: o agente não respondeu, e eu tento de novo sozinho.` : `${name} ainda está na fila.`;
    if (paused && one.kind !== "errand") return `${name} está à espera. ${paused}`;
    const [did, all] = one.kind === "work" ? [steps.filter(({ status }) => status).length, steps.length] : [asked, questions.length];
    if (one.kind === "errand" || !all) return `${name} ${since((now - one.createdAt.getTime()) / 1000)}.`;
    if (did >= all) return `${name} está quase: ${draft ? "estou conferindo o resultado" : "falta rever e escrever"}.`;
    return `${name} vai em ${did} de ${many(all, one.kind === "work" ? "etapa" : "pergunta", one.kind === "work" ? "etapas" : "perguntas")}${findings.length ? `, com ${many(findings.length, "descoberta", "descobertas")}` : ""}.`;
  }).join(" ");
}

/** O que se diz quando um acaba: a notícia, e não só que há uma. */
export function endedAloud(one: Research): string {
  if (one.status !== "done") return `Não consegui terminar ${nameOf(one)}.`;
  return one.state.aloud ? `Terminei ${nameOf(one)}. ${one.state.aloud}` : `Terminei ${nameOf(one)}. O resultado está na conversa.`;
}
