import type { Send } from "./connection.ts";
import { plain, readHome, setDevice } from "./home.ts";
import type { Home } from "./tools.ts";

export interface Order { readonly on: boolean; readonly target: string }

const ORDER = /^(?:(?:ei |oi )?astro )?(?:por favor )?(?:pode )?(acend(?:e|a|er)|lig(?:a|ue|ar)|apag(?:a|ue|ar)|deslig(?:a|ue|ar)) (?:(?:a|as|o|os) )?(.+?)(?: por favor)?$/;
const ANY_LIGHT = new Set(["luz", "luzes", "lampada"]);

/** Uma ordem simples, sem mais nada: "apaga a luz da sala". O resto é com o modelo. */
export function orderIn(message: string): Order | undefined {
  if (message.length > 60 || message.includes("?")) return undefined;
  const found = ORDER.exec(plain(message.replace(/[.,!]/g, " ").replace(/\s+/g, " ")));
  return found ? { on: /^(?:acend|lig)/.test(found[1]!), target: found[2]! } : undefined;
}

/** As últimas ordens simples que ficaram no histórico sem resposta: foram cumpridas aqui, e o modelo não o vê. */
export function ordersDone(messages: readonly unknown[]): string[] {
  const all = messages as ReadonlyArray<{ role?: string; content?: unknown }>;
  return all.flatMap(({ role, content }, i) => {
    if (role !== "user" || all[i + 1]?.role === "assistant") return [];
    const texts = typeof content === "string" ? [content] : (content as Array<{ text?: string }>).map(({ text = "" }) => text);
    // O OpenClaw pode pôr informação da conversa antes do que a pessoa escreveu.
    return texts.map((text) => text.split("\n").at(-1)!.trim()).filter((text) => orderIn(text));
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

/** Os pedidos que chegaram pela página do dono. */
const MINE_MS = 60_000;

/**
 * Acende e apaga sem chamar o modelo, que demora mais do que a lâmpada.
 * Quem não é o dono, ou qualquer dúvida ou erro, segue para o modelo, como sempre.
 */
export class Shortcut {
  readonly #mine = new Map<string, number>();
  readonly #home: Home;
  readonly #allowed: (runId: string) => boolean;
  constructor(home: Home, allowed: (runId: string) => boolean) { this.#home = home; this.#allowed = allowed; }

  /** A página do dono avisa que este pedido é seu. */
  expect(runId: unknown, now = Date.now()): void {
    for (const [id, at] of this.#mine) if (now - at > MINE_MS) this.#mine.delete(id);
    if (typeof runId === "string" && runId.length <= 100) this.#mine.set(runId, now);
  }

  async reply(message: string, runId: string | undefined, now = Date.now()): Promise<string | undefined> {
    const at = runId === undefined ? undefined : this.#mine.get(runId);
    if (runId === undefined || at === undefined) return undefined;
    this.#mine.delete(runId);
    const order = now - at > MINE_MS ? undefined : orderIn(message);
    if (!order) return undefined;
    return this.#home(async (send) => {
      const light = await lightFor(send, order.target);
      if (!light || !this.#allowed(runId)) return undefined;
      const { confirmed } = await setDevice(send, light, { on: order.on });
      if (!confirmed) return "Mandei o pedido, mas a lâmpada ainda não confirmou.";
      return order.on ? "Acesa." : "Apagada.";
    }).catch(() => undefined);
  }
}
