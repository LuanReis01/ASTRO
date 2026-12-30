import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { PlanSign, Signs } from "./signs.ts";

/** O que infra/host/monitor.sh escreve a cada minuto. As horas vêm em segundos. */
export interface Checked {
  readonly at: number;
  readonly home: boolean;
  readonly disk: number;
  readonly memory: number;
  readonly backup: number | null;
  readonly problems: Readonly<Record<string, number>>;
}

/** Um problema, desde quando (em milissegundos). */
export interface Problem { readonly name: string; readonly since: number }

const MIN = 60_000;
/** A monitorização corre a cada minuto. Mais do que isto, parou. */
const STALE_MS = 10 * MIN;

/** Como o ASTRO conta cada problema. `fix` só aparece escrito: um comando não se diz em voz alta. */
const WORDS: Readonly<Record<string, { readonly broken: string; readonly fixed: string; readonly fix?: string }>> = {
  "memoria": { broken: "a memória não responde, por isso consigo conversar, mas não me lembro de nada", fixed: "a memória voltou" },
  "voz": { broken: "a voz não responde, por isso só funciono por texto", fixed: "a voz voltou" },
  "casa": { broken: "a casa não responde, por isso não consigo mexer nos aparelhos nem na Alexa", fixed: "a casa voltou a responder" },
  "rede": { broken: "a rede privada, o Tailscale, está desligada", fixed: "a rede privada voltou" },
  "rede-chave": { broken: "a chave do Tailscale na VM expira em menos de 14 dias", fixed: "a chave do Tailscale está em dia", fix: "Desative a expiração da chave no site do Tailscale." },
  "disco": { broken: "o disco do servidor está quase cheio", fixed: "o disco do servidor voltou a ter espaço" },
  "ram": { broken: "a RAM do servidor está quase esgotada", fixed: "a RAM do servidor voltou ao normal" },
  "copia-chave": { broken: "as cópias de segurança ainda não estão ativadas", fixed: "as cópias de segurança estão ativadas", fix: "Na VM: sudo astro copia chave" },
  "copia-velha": { broken: "faz mais de 36 horas que não há uma cópia de segurança", fixed: "as cópias de segurança voltaram", fix: "Na VM: sudo astro copia criar" },
  "google": { broken: "o Google deixou de aceitar a conta, por isso estou sem calendário e sem e-mail", fixed: "o Google voltou a aceitar a conta", fix: "Na VM: sudo astro google" },
  "monitor": { broken: "a verificação da VM parou, por isso não sei como estão a memória, a voz e a casa", fixed: "a verificação da VM voltou", fix: "Na VM: sudo astro estado" },
};

export function readChecked(file: string): Checked | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Checked;
  } catch {
    return undefined;
  }
}

/** Tudo o que está mal agora, do mais antigo para o mais recente. */
export function problemsIn(checked: Checked | undefined, { googleRefusedSince }: Signs, now = Date.now()): Problem[] {
  const google = googleRefusedSince?.();
  const found: Problem[] = google === undefined ? [] : [{ name: "google", since: google }];
  if (!checked || now - checked.at * 1000 > STALE_MS) found.push({ name: "monitor", since: checked ? checked.at * 1000 : now });
  // Os problemas do próprio Gateway ficam de fora: se o ASTRO está a responder, já passaram.
  else for (const [name, since] of Object.entries(checked.problems)) if (WORDS[name]) found.push({ name, since: since * 1000 });
  return found.sort((a, b) => a.since - b.since);
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
function lasting(ms: number): string {
  if (ms < 2 * MIN) return "agora mesmo";
  if (ms < 60 * MIN) return `há ${Math.floor(ms / MIN)} minutos`;
  if (ms < 48 * 60 * MIN) return `há ${count(Math.floor(ms / 60 / MIN), "hora", "horas")}`;
  return `há ${Math.floor(ms / 24 / 60 / MIN)} dias`;
}
/** O tempo que falta, sem precisar do fuso da pessoa. */
function until(ms: number): string {
  if (ms < 60 * MIN) return `daqui a ${count(Math.max(1, Math.ceil(ms / MIN)), "minuto", "minutos")}`;
  if (ms < 48 * 60 * MIN) return `daqui a ${count(Math.round(ms / 60 / MIN), "hora", "horas")}`;
  return `daqui a ${Math.round(ms / 24 / 60 / MIN)} dias`;
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const listed = (parts: readonly string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}`);

const BRANDS: ReadonlyArray<readonly [RegExp, string]> = [[/gemma/i, "Gemma"], [/qwen/i, "Qwen"], [/^openai|gpt/i, "ChatGPT"], [/claude/i, "Claude"]];
const brand = (model: string) => BRANDS.find(([pattern]) => pattern.test(model))?.[1] ?? model;

/** Porque é que o trabalho em segundo plano está parado, se estiver. */
function pausedFor({ pause }: PlanSign, now: number): string | undefined {
  if (!pause) return undefined;
  if (pause.reason === "paying") return "O plano Claude Pro acabou e o Claude está gastando créditos pagos: parei o trabalho em segundo plano.";
  if (pause.reason === "day") return "O trabalho em segundo plano já gastou o máximo de hoje e continua amanhã.";
  return `O trabalho em segundo plano está em pausa para sobrar Claude Pro para você, e continua ${until(pause.until! - now)}.`;
}
function planLines(plan: PlanSign, now: number): string[] {
  const used = [plan.hours && `${plan.hours.used}% das 5 horas`, plan.week && `${plan.week.used}% da semana`].filter((part) => part !== undefined);
  const paused = pausedFor(plan, now);
  return [...(used.length ? [`Do Claude Pro estão usados ${listed(used)}, contando o que você faz fora daqui (visto ${lasting(now - plan.at!)}).`] : []), ...(paused ? [paused] : [])];
}

/** O relatório, em frases curtas, para se ler e para se ouvir. */
export function report(checked: Checked | undefined, signs: Signs, now = Date.now()): string {
  const problems = problemsIn(checked, signs, now);
  const bad = new Set(problems.map(({ name }) => name));
  const lines = problems.length === 0 ? ["Todos os sistemas funcionando."]
    : [`${problems.length === 1 ? "Há um problema" : `Há ${problems.length} problemas`}.`,
      ...problems.map(({ name, since }) => `${capital(WORDS[name]!.broken)} (${lasting(now - since)}).`)];
  if (checked && !bad.has("monitor")) {
    const fine = [["memoria", "a memória"], ["voz", "a voz"], ...(checked.home ? [["casa", "a casa"]] : [])].filter(([name]) => !bad.has(name!)).map(([, text]) => text!);
    if (fine.length) lines.push(`${capital(listed(fine))} ${fine.length === 1 ? "responde" : "respondem"} normalmente.`);
    lines.push(`No servidor, disco em ${checked.disk}% e RAM em ${checked.memory}%.`);
    if (checked.backup !== null && !bad.has("copia-velha")) lines.push(`Última cópia de segurança ${lasting(now - checked.backup * 1000)}.`);
  }
  const resting = [...new Set((signs.resting?.() ?? []).map(brand))];
  if (resting.length) lines.push(`${listed(resting)} ${resting.length === 1 ? "recusou" : "recusaram"} pedidos há pouco, provavelmente pelo limite de uso, e ${resting.length === 1 ? "fica" : "ficam"} de fora por enquanto.`);
  const extra = signs.extra?.();
  if (extra?.used) lines.push(extra.used < extra.limit ? `Hoje passei ${extra.used} de ${extra.limit} perguntas mais exigentes para o Claude Pro.`
    : `Já passei hoje as ${extra.limit} perguntas mais exigentes que posso para o Claude Pro: até a meia-noite respondem os modelos gratuitos.`);
  const plan = signs.plan?.();
  if (plan) lines.push(...planLines(plan, now));
  const pc = signs.pc?.();
  if (pc !== undefined) lines.push(pc ? "O PC está ligado." : "O PC está desligado ou suspenso.");
  return lines.join(" ");
}

const planOf = (plan: PlanSign | undefined, now: number) => plan
  ? { at: plan.at ?? null, hours: plan.hours ?? null, week: plan.week ?? null, runs: plan.today.runs, paused: pausedFor(plan, now) ?? null } : null;

/** O mesmo, em partes, para a página do dono. */
export function statusOf(checked: Checked | undefined, signs: Signs, now = Date.now()) {
  const problems = problemsIn(checked, signs, now);
  const bad = new Set(problems.map(({ name }) => name));
  // Sem uma verificação recente, não se garante o resto.
  const seen = checked && !bad.has("monitor") ? checked : undefined;
  return {
    problems: problems.map(({ name, since }) => ({ text: `${capital(WORDS[name]!.broken)}.`, since, fix: WORDS[name]!.fix ?? null })),
    server: seen ? {
      systems: [["memoria", "Memória"], ["voz", "Voz"], ...(seen.home ? [["casa", "Casa"]] : [])].map(([name, label]) => ({ name: label!, ok: !bad.has(name!) })),
      disk: seen.disk, memory: seen.memory, backup: seen.backup === null ? null : seen.backup * 1000,
    } : null,
    resting: [...new Set((signs.resting?.() ?? []).map(brand))],
    extra: signs.extra?.() ?? null,
    plan: planOf(signs.plan?.(), now),
    pc: signs.pc?.() ?? null,
  };
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const START = "(?:(?:ei |oi )?astro )?(?:(?:me )?(?:da|de|faz|faca|fazer|mostra|mostre|quero|roda|rode|executa|execute|corre|corra) )?(?:me )?(?:(?:o|um|seu|teu) )*";
const END = "(?: (?:completo|agora|por favor|astro))*";
const ASKED = new RegExp(`^${START}(?:(?:relatorio|status|estado|diagnostico|autodiagnostico)(?: (?:geral|completo))? (?:de|do|dos) (?:seus |teus )?sistemas?|(?:auto ?)?diagnostico|status(?: geral)?|relatorio de status`
  + `|(?:como )?(?:estao|esta|andam) (?:os |o )?(?:seus |teus )?sistemas?|(?:esta )?tudo funcionando(?: (?:com voce|contigo|ai))?|todos os sistemas (?:funcionando|operacionais))${END}$`);

/** A pessoa pergunta como está o próprio ASTRO, e mais nada. Um texto começado por "/" é uma mensagem como as outras. */
export const asksReport = (message: string) => message.length <= 80 && !message.trimStart().startsWith("/") && ASKED.test(plain(message));

const ABOUT = /\b(?:sistemas?|diagnostico|funciona|funcionando|funcionar|avari\w*|defeito|problemas?|falh\w*|quebr\w*|copias? de seguranca|backup|aviso|avisou|disco|responde)\b/;
/** A mensagem pode ser sobre o estado do ASTRO. Na dúvida, o relatório vai com ela. */
export const mayAskHealth = (message: string) => message.length <= 400 && ABOUT.test(plain(message));

/** O OpenClaw esconde do modelo as respostas que não são dele. Aqui, se a última pergunta foi pelo relatório. */
export function reportedBefore(messages: readonly unknown[]): boolean {
  const { role, content } = (messages.at(-1) ?? {}) as { role?: string; content?: unknown };
  if (role !== "user") return false;
  const texts = typeof content === "string" ? [content] : Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? "") : [];
  return texts.some((text) => asksReport(text.split("\n").at(-1)!));
}

/** O que já se contou de cada problema, em milissegundos. */
export type Told = Readonly<Record<string, { readonly at: number; readonly open: boolean; readonly gone?: number }>>;
export interface News { readonly text: string; readonly spoken: string }

/** Um serviço que reinicia fica bom sozinho em menos tempo do que isto. */
const LASTS_MS = 5 * MIN;
/** O mesmo problema, a ir e vir, não se conta outra vez antes disto. */
const AGAIN_MS = 6 * 60 * MIN;

/** O que há de novo para contar, e o que fica contado. De noite guarda-se para a manhã. */
export function newsIn(problems: readonly Problem[], told: Told, awake: boolean, now = Date.now()): { readonly news?: News; readonly told: Told } {
  const next: Record<string, Told[string]> = {};
  const current = new Map(problems.map((problem) => [problem.name, problem]));
  const broken: string[] = [];
  const fixed: string[] = [];
  // Sem a verificação da VM, não se sabe se os outros problemas passaram.
  const blind = current.has("monitor");
  for (const [name, { at, open, gone }] of Object.entries(told)) {
    if (current.has(name) || blind && name !== "google") next[name] = { at, open };
    else if (open && awake && gone !== undefined && now - gone >= LASTS_MS) { fixed.push(name); next[name] = { at, open: false }; }
    else if (open || now - at < AGAIN_MS) next[name] = { at, open, ...(open && { gone: gone ?? now }) };
  }
  for (const { name, since } of problems) {
    const before = next[name];
    if (!awake || before?.open || now - since < LASTS_MS || before && now - before.at < AGAIN_MS) continue;
    broken.push(name);
    next[name] = { at: now, open: true };
  }
  if (broken.length + fixed.length === 0) return { told: next };
  const say = (names: string[], kind: "broken" | "fixed") => names.map((name) => `${capital(WORDS[name]![kind])}.`);
  const spoken = [...say(broken, "broken"), ...say(fixed, "fixed")].join(" ");
  const fixes = broken.flatMap((name) => WORDS[name]!.fix ?? []);
  return { news: { spoken, text: [spoken, ...fixes].join("\n") }, told: next };
}

/** Fica num ficheiro e não na base de dados, que pode ser o que avariou. */
export class ToldFile {
  readonly #file: string;
  /** O último, mesmo que não tenha ficado escrito: com o disco cheio, o mesmo aviso saía a cada minuto. */
  #last: Told | undefined;
  constructor(file: string) { this.#file = file; }

  read(): Told {
    if (this.#last) return this.#last;
    try {
      return JSON.parse(readFileSync(this.#file, "utf8")) as Told;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return {};
      throw error;
    }
  }

  write(told: Told): void {
    this.#last = told;
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.#file}.novo`, JSON.stringify(told), { mode: 0o600 });
    renameSync(`${this.#file}.novo`, this.#file);
  }
}
