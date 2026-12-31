import { isStopped, keepUndo } from "@astro/policy";
import { PC_STEPS, type PcStep, type PcSteps } from "./bridge.ts";
import { PcOff, type Hub } from "./hub.ts";
import { check, undoOf } from "./tools.ts";

const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
/** Uma aplicação acabada de abrir demora a mostrar a janela, e só tem volume depois de tocar alguma coisa. */
const WAIT_MS = { window: 20_000, app_volume: 5_000 } as const;
const NOT_YET = /não está aberto|não está usando o som/;

/** O nome da lista a que este se refere. "Steam" chega para "Steam (beta)", se não houver dúvida. É a regra do agente. */
function pick(names: readonly string[], wanted: string): string {
  const key = plain(wanted);
  const same = names.find((name) => plain(name) === key);
  if (same) return same;
  const like = key.length < 3 ? [] : names.filter((name) => plain(name).includes(key));
  if (like.length === 1) return like[0]!;
  throw new Error(`No PC não há "${wanted}" na lista autorizada. Há: ${names.join(", ") || "nada"}. Para autorizar uma aplicação: menu Iniciar, ASTRO - Autorizar aplicações.`);
}

const listOf = (status: Readonly<Record<string, unknown>>, name: string) =>
  (Array.isArray(status[name]) ? (status[name] as unknown[]).filter((one) => typeof one === "string") : []);

export function createSteps(hub: Pick<Hub, "call" | "name">, retryMs = 1_000): PcSteps {
  return {
    async check(given) {
      if (hub.name === undefined) throw new Error("O ASTRO ainda não está ligado a um PC.");
      const read = given.map(({ do: _, ...one }) => {
        if (!PC_STEPS.includes(one["action"] as PcStep["action"])) throw new Error(`Numa rotina, o passo pc é ${PC_STEPS.join(", ")}.`);
        const { action, rest } = check(one);
        const { volume } = rest;
        if (volume !== undefined && (!Number.isInteger(volume) || (volume as number) < 0 || (volume as number) > 100)) throw new Error("O volume vai de 0 a 100.");
        if (action === "window" && rest["target"] === undefined) throw new Error("Numa rotina, window precisa de target.");
        return { do: "pc" as const, action, ...rest } as PcStep;
      });
      if (!read.some(({ target }) => target !== undefined)) return read;
      const status = await hub.call("status", {}, 20_000).catch((error: unknown) => {
        throw error instanceof PcOff ? new Error("O PC está desligado. Ligue-o para guardar a rotina, porque é ele que confirma os nomes das aplicações.") : error;
      }) as Readonly<Record<string, unknown>>;
      const apps = listOf(status, "apps");
      const places = [...apps, ...listOf(status, "sites"), ...listOf(status, "folders")];
      return read.map((step) => (step.target === undefined ? step : { ...step, target: pick(step.action === "open" ? places : apps, step.target) }));
    },

    async run({ do: _, action, ...params }, opened, runId) {
      const wait = action === "window" || action === "app_volume" ? WAIT_MS[action] : 0;
      const until = Date.now() + (params.target !== undefined && opened.has(params.target) ? wait : 0);
      for (;;) {
        if (isStopped()) throw new Error("O travão de emergência está puxado.");
        try {
          const result = (await hub.call(action, params, 20_000) ?? {}) as Readonly<Record<string, unknown>>;
          const done = runId === undefined ? undefined : undoOf(hub, action, params, result);
          if (done) keepUndo({ kind: "pc", runId, ...done });
          if (result["closed"] === false) throw new Error(`${params.target} ainda tem uma janela aberta: pode estar perguntando se é para salvar.`);
          return;
        } catch (error) {
          if (Date.now() >= until || !NOT_YET.test((error as Error).message)) throw error;
          await new Promise((ok) => setTimeout(ok, retryMs));
        }
      }
    },
  };
}
