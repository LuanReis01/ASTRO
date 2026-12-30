import type { Improvement } from "./store.ts";

const REAL = "https://api.anthropic.com";
const TIMEOUT_MS = 30_000;
/** O serviço não aceita textos maiores do que isto. */
const LONGEST = 65_536;
/** O texto do guia diz à tarefa para não fazer nada quando o recebe. */
export const TEST_MARK = "TESTE DE LIGAÇÃO DO ASTRO";

/** Uma só tarefa do Claude na nuvem. O código de acesso só serve para a iniciar. */
export interface Task { readonly id: string; readonly token: string }

export type Outcome =
  | { readonly kind: "sent"; readonly url: string }
  /** Certamente não começou: pode repetir-se sem risco de haver dois trabalhos iguais. */
  | { readonly kind: "later"; readonly seconds: number }
  | { readonly kind: "failed"; readonly why: string };

function host(fake = process.env["ASTRO_MELHORIAS_FALSO"]): string {
  if (!fake) return REAL;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(fake)) throw new Error("ASTRO_MELHORIAS_FALSO só aceita http://127.0.0.1:PORTA");
  return fake;
}

/** Tira-os do ambiente, para não passarem aos programas que o Gateway abre. */
export function takeTask(env = process.env): Task | undefined {
  const [id, token] = [env["ASTRO_MELHORIAS_TAREFA"], env["ASTRO_MELHORIAS_CODIGO"]];
  delete env["ASTRO_MELHORIAS_TAREFA"];
  delete env["ASTRO_MELHORIAS_CODIGO"];
  if (!id || !token) return undefined;
  if (!/^trig_[A-Za-z0-9]+$/.test(id)) throw new Error("astro-improvements: a tarefa da nuvem não é válida");
  return { id, token };
}

function post(task: Task, text: string): Promise<Response> {
  return fetch(`${host()}/v1/claude_code/routines/${task.id}/fire`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify({ text }),
    headers: {
      authorization: `Bearer ${task.token}`, "content-type": "application/json",
      "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01",
    },
  });
}

const REFUSED: Readonly<Record<number, string>> = {
  400: "a tarefa está em pausa ou recusou o pedido",
  401: "o código de acesso já não serve",
  403: "a conta Claude não tem acesso às tarefas na nuvem",
  404: "a tarefa já não existe",
};
/** Falhas em que o pedido nem chegou a sair. */
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
export const UNSURE = "não sei se o pedido chegou. Antes de tentar de novo, veja em claude.ai/code se o trabalho já começou";

/** Cada pedido aceite começa um trabalho novo, por isso só se repete quando é certo que não foi aceite. */
export async function fire(task: Task, text: string): Promise<Outcome> {
  let response: Response;
  try {
    response = await post(task, text);
  } catch (error) {
    const code = ((error as Error).cause as { code?: string } | undefined)?.code ?? "";
    return NOT_SENT.has(code) ? { kind: "later", seconds: 0 } : { kind: "failed", why: UNSURE };
  }
  const body = await response.json().catch(() => ({})) as { claude_code_session_url?: unknown };
  if (response.ok) {
    const url = String(body.claude_code_session_url);
    return /^https:\/\/claude\.ai\/code\/[\w-]+$/.test(url) ? { kind: "sent", url } : { kind: "failed", why: UNSURE };
  }
  if (response.status === 429 || response.status === 503) return { kind: "later", seconds: Number(response.headers.get("retry-after")) || 0 };
  return { kind: "failed", why: REFUSED[response.status] ?? UNSURE };
}

/**
 * Confirma o código de acesso sem iniciar um trabalho: o texto é maior do que o serviço aceita,
 * por isso um código certo recebe 400 e um errado 401.
 */
export async function check(task: Task): Promise<void> {
  const response = await post(task, TEST_MARK.padEnd(LONGEST + 1, "."));
  await response.body?.cancel();
  if (response.ok || response.status === 400) return;
  throw new Error(REFUSED[response.status] ?? `o serviço respondeu com o erro ${response.status}. Tenta mais tarde`);
}

/** Sem isto, o ASTRO instalava a função e não sabia dizer ao dono que já a tinha. */
const WHEN_DONE = "O dono pediu isto ao ASTRO e espera que ele o avise. No mesmo pull request, acrescenta a packages/openclaw-improvements/src/settled.ts "
  + "uma entrada com este título, sem lhe mudar nada, status done e, em outcome, uma ou duas frases em português do Brasil que digam como usar a função. "
  + "Se concluíres que não se deve ou não se consegue fazer, abre um pull request só com a entrada, com status rejected e o porquê em palavras simples.";

/** O que a tarefa recebe. Quem manda no trabalho é o texto do guia; isto é só a descrição do que se aprovou. */
export function orderFor({ number, title, news, benefit, change, risk, sources, adjustments, asked }: Improvement): string {
  return JSON.stringify({ melhoria: number, titulo: title, novidade: news, beneficio: benefit, mudanca: change, riscos: risk, fontes: sources, ajustes_do_dono: adjustments, ...(asked && { ao_acabar: WHEN_DONE }) }, null, 2);
}
