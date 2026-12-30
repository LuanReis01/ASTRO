import type { Send } from "./connection.ts";
import { plain, readHome, setDevice } from "./home.ts";
import { keyOf } from "./routines.ts";
import { keepDevice, type Home, type RoutineBook } from "./tools.ts";

export interface Order { readonly on: boolean; readonly target: string }

const START = "^(?:e )?(?:(?:ei |oi )?astro )?(?:(?:e|agora|entao|por favor) )*(?:ja )?(?:pode )?(acend(?:e|a|er)|lig(?:a|ue|ar)|apag(?:a|ue|ar)|deslig(?:a|ue|ar))";
const END = "(?: (?:agora|por favor))*$";
const ORDER = new RegExp(`${START} (?:(?:a|as|o|os) )?(.+?)${END}`);
/** "Agora pode desligar": só se sabe o quê pela ordem anterior. */
const AGAIN = new RegExp(`${START}(?: (?:ela|de novo|outra vez))*${END}`);
const ANY_LIGHT = new Set(["luz", "luzes", "lampada"]);

const read = (message: string, pattern: RegExp) =>
  (message.length > 60 || message.includes("?") ? undefined : pattern.exec(plain(message.replace(/[.,!]/g, " ").replace(/\s+/g, " "))) ?? undefined);
const turnsOn = (verb: string) => /^(?:acend|lig)/.test(verb);

/** Uma ordem simples, sem mais nada: "apaga a luz da sala". O resto é com o modelo. */
export function orderIn(message: string): Order | undefined {
  const found = read(message, ORDER);
  return found && !againIn(message) ? { on: turnsOn(found[1]!), target: found[2]! } : undefined;
}

/** Uma ordem que não diz a que aparelho: "agora pode desligar". */
export function againIn(message: string): { readonly on: boolean } | undefined {
  const found = read(message, AGAIN);
  return found && { on: turnsOn(found[1]!) };
}

const ROUTINE = /^(?:(?:ei |oi )?astro )?(?:(?:ativ|execut|rod|inici|faz|faç|corr)\p{L}* )?(?:(?:a )?rotina )?(?:(?:(?:lig|entr|coloc|mud|abr|pass)\p{L}* )?(?:(?:o|no|em|para o|pro) )?(?=modo ))?(.+?)$/u;

/** O nome que a mensagem pode estar a dizer: "Boa noite", "ASTRO, ativa a rotina Boa noite", "liga o modo trabalho". */
export function routineIn(message: string): string | undefined {
  if (message.length > 100 || message.includes("?")) return undefined;
  return ROUTINE.exec(keyOf(message))?.[1];
}

/** As últimas ordens simples que ficaram no histórico sem resposta: foram cumpridas aqui, e o modelo não o vê. */
export function ordersDone(messages: readonly unknown[], routines: ReadonlySet<string> = new Set()): string[] {
  const all = messages as ReadonlyArray<{ role?: string; content?: unknown }>;
  return all.flatMap(({ role, content }, i) => {
    if (role !== "user" || all[i + 1]?.role === "assistant") return [];
    const texts = typeof content === "string" ? [content] : (content as Array<{ text?: string }>).map(({ text = "" }) => text);
    // O OpenClaw pode pôr informação da conversa antes do que a pessoa escreveu.
    return texts.map((text) => text.split("\n").at(-1)!.trim()).filter((text) => orderIn(text) || againIn(text) || routines.has(routineIn(text) ?? ""));
  }).slice(-5);
}

/** A única lâmpada que a pessoa pode querer dizer. Com qualquer dúvida, nenhuma. */
async function lightFor(send: Send, target: string) {
  const { appliances } = await readHome(send);
  const named = appliances.filter(({ name }) => plain(name) === target);
  const lights = appliances.filter(({ kind }) => kind === "light");
  const found = named.length ? named : ANY_LIGHT.has(target) ? lights : [];
  return found.length === 1 && found[0]!.kind === "light" && found[0]!.available ? found[0] : undefined;
}

/** Corre a rotina guardada com este nome, se houver e se `allowed` deixar. */
export type RunSaved = (name: string, allowed: () => boolean, runId: string) => ReturnType<RoutineBook["run"]>;

export const outcomeOf = (name: string, failures: readonly string[]) =>
  (failures.length ? `Rotina ${name} feita, menos isto: ${failures.join("; ")}.` : `Rotina ${name} feita.`);

/** Os pedidos que chegaram pela página do dono. */
const MINE_MS = 60_000;
/** Tempo em que "agora pode desligar" ainda fala da última lâmpada. */
const AGAIN_MS = 5 * 60_000;

/**
 * Acende e apaga sem chamar o modelo, que demora mais do que a lâmpada.
 * Quem não é o dono, ou qualquer dúvida ou erro, segue para o modelo, como sempre.
 */
export class Shortcut {
  readonly #mine = new Map<string, number>();
  /** A lâmpada em que se mexeu a pedido da mensagem anterior. "several": foram várias coisas, e não se sabe qual. */
  #last: { readonly id: string; readonly at: number } | "several" | undefined;
  readonly #home: Home;
  readonly #allowed: (toolName: string, params: Record<string, unknown>, runId: string) => boolean;
  readonly #routines: RunSaved;
  constructor(home: Home, allowed: (toolName: string, params: Record<string, unknown>, runId: string) => boolean, routines: RunSaved) {
    this.#home = home;
    this.#allowed = allowed;
    this.#routines = routines;
  }

  /** A página do dono avisa que este pedido é seu. */
  expect(runId: unknown, now = Date.now()): void {
    for (const [id, at] of this.#mine) if (now - at > MINE_MS) this.#mine.delete(id);
    if (typeof runId === "string" && runId.length <= 100) this.#mine.set(runId, now);
  }

  /** O modelo mexeu neste aparelho. */
  touched(id: string, now = Date.now()): void {
    this.#last = this.#last === undefined || this.#last !== "several" && this.#last.id === id ? { id, at: now } : "several";
  }

  async reply(message: string, runId: string | undefined, now = Date.now()): Promise<string | undefined> {
    const last = this.#last;
    this.#last = undefined;
    const at = runId === undefined ? undefined : this.#mine.get(runId);
    if (runId === undefined || at === undefined) return undefined;
    this.#mine.delete(runId);
    if (now - at > MINE_MS) return undefined;
    const routine = routineIn(message);
    const ran = routine && await this.#routines(routine, () => this.#allowed("astro_home_routine", { action: "run" }, runId), runId).catch(() => undefined);
    if (ran) return outcomeOf(ran.name, ran.failures);
    const order = orderIn(message);
    const again = againIn(message);
    const before = again && last && last !== "several" && now - last.at < AGAIN_MS ? last.id : undefined;
    if (!order && before === undefined) return undefined;
    const { on } = (order ?? again)!;
    return this.#home(async (send) => {
      const light = order ? await lightFor(send, order.target)
        : (await readHome(send)).appliances.find(({ id, kind, available }) => id === before && kind === "light" && available);
      if (!light || !this.#allowed("astro_home_set", {}, runId)) return undefined;
      const { confirmed } = await setDevice(send, light, { on });
      this.touched(light.id);
      keepDevice(this.#home, light, runId);
      if (!confirmed) return "Mandei o pedido, mas a lâmpada ainda não confirmou.";
      return on ? "Acesa." : "Apagada.";
    }).catch(() => undefined);
  }
}
