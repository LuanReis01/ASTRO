import { askPcSteps, PC_STEPS, type PcStep } from "@astro/openclaw-pc/bridge";
import type { Send } from "./connection.ts";
import { check, command, findDevice, findEcho, findRoutine, plain, press, say, setDevice, type Appliance, type Change } from "./home.ts";

/** Um passo de uma rotina. */
export type Step =
  | { readonly do: "device"; readonly device: string } & Change
  | { readonly do: "say" | "alexa"; readonly text: string; readonly alexa?: string | undefined }
  | { readonly do: "alexa_routine"; readonly text: string }
  | PcStep;

const MAX_STEPS = 12;
const TEXT_MAX = { say: 500, alexa: 200, alexa_routine: 100 } as const;
const optional = <T extends "string" | "number">(value: unknown, type: T) =>
  (typeof value === type ? value as T extends "string" ? string : number : undefined);
/** Sem o que não se disse, para a rotina guardada ficar legível. */
const tidy = <T extends object>(step: T) => Object.fromEntries(Object.entries(step).filter(([, value]) => value !== undefined)) as T;

export function changeOf(params: Readonly<Record<string, unknown>>): Change {
  return {
    on: params["on"] === true, level: optional(params["level"], "number"), color: optional(params["color"], "string"),
    kelvin: optional(params["kelvin"], "number"), temperature: optional(params["temperature"], "number"), mode: optional(params["mode"], "string"),
  };
}

const THE_PC = /^(?:o )?(?:pc|computador)$/;
/** O que a pessoa mandou abrir: de "abre" até à ordem seguinte. */
const OPENED = /\babr(?:a|e|ir|indo)\b(.*?)(?=\b(?:poe|ponha|coloca|coloque|deixa|deixe|minimiza|fecha|baixa|aumenta|liga|desliga|acende|apaga|toca|arruma|passa)\b|$)/g;

/**
 * Acerta o que o modelo gratuito costuma trocar nos passos do PC: esquece o do, dá "pc" como aplicação do volume geral, e
 * arruma a janela sem a abrir quando a pessoa disse "abre o Word à esquerda". Antes da autorização, para ela ver o que vai ficar.
 */
export function mendSteps(given: readonly unknown[], said = ""): unknown[] {
  const toOpen = [...plain(said).matchAll(OPENED)].map(([, what]) => ` ${what!.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `).join("");
  const opened = new Set<string>();
  return given.flatMap((one) => {
    if (typeof one !== "object" || one === null) return [one];
    const step = { ...one } as Record<string, unknown>;
    if (step["do"] === undefined && PC_STEPS.includes(step["action"] as PcStep["action"])) step["do"] = "pc";
    if (step["do"] !== "pc") return [step];
    const target = typeof step["target"] === "string" ? plain(step["target"]) : "";
    if (step["action"] === "sound" && THE_PC.test(target)) delete step["target"];
    if (step["action"] === "open") opened.add(target);
    if (step["action"] !== "window" || !target || opened.has(target) || !toOpen.includes(` ${target} `)) return [step];
    opened.add(target);
    return [{ do: "pc", action: "open", target: step["target"] }, step];
  });
}

/** Confirma cada passo contra a casa, para uma rotina não falhar só quando já ninguém está a ver. */
export async function readSteps(send: Send, given: unknown): Promise<Step[]> {
  if (!Array.isArray(given) || given.length === 0 || given.length > MAX_STEPS) throw new Error(`Uma rotina tem de 1 a ${MAX_STEPS} passos.`);
  const steps: Step[] = [];
  const onPc = (given as Array<Record<string, unknown>>).filter((one) => one["do"] === "pc");
  const pc = onPc.length ? await askPcSteps().check(onPc) : [];
  for (const one of given as Array<Record<string, unknown>>) {
    const kind = one["do"];
    if (kind === "pc") {
      steps.push(pc.shift()!);
      continue;
    }
    if (kind === "device") {
      if (typeof one["on"] !== "boolean") throw new Error("Cada passo device precisa de on.");
      const device = await findDevice(send, optional(one["device"], "string"));
      const change = changeOf(one);
      check(device, change);
      steps.push(tidy({ do: kind, device: device.name, ...change }));
      continue;
    }
    if (kind !== "say" && kind !== "alexa" && kind !== "alexa_routine") throw new Error("do é device, say, alexa, alexa_routine ou pc.");
    const text = String(one["text"] ?? "").trim();
    if (!text || text.length > TEXT_MAX[kind]) throw new Error(`O passo ${kind} precisa de text, com até ${TEXT_MAX[kind]} caracteres.`);
    if (kind === "alexa_routine") steps.push({ do: kind, text: (await findRoutine(send, text)).name });
    else {
      const alexa = optional(one["alexa"], "string");
      steps.push(tidy({ do: kind, text, alexa: (await findEcho(send, alexa)).name }));
    }
  }
  return steps;
}

export interface Outcome { readonly failures: readonly string[] }

/**
 * Corre os passos por ordem. Um que falhe não impede os outros. Devolve o que correu mal, em palavras.
 * `changed` recebe cada aparelho como estava antes. `runId`: a pessoa pediu-a agora, e pode mandar desfazer.
 */
export async function runSteps(send: Send, steps: readonly Step[], changed?: (before: Appliance) => void, runId?: string): Promise<Outcome> {
  const failures: string[] = [];
  const opened = new Set<string>();
  const run = async (step: Step): Promise<string | undefined> => {
    try {
      if (step.do === "device") {
        const before = await findDevice(send, step.device);
        const { confirmed, device } = await setDevice(send, before, changeOf(step as unknown as Record<string, unknown>));
        changed?.(before);
        return confirmed ? undefined : `${device.name} não confirmou`;
      }
      if (step.do === "pc") {
        await askPcSteps().run(step, opened, runId);
        if (step.action === "open" && step.target !== undefined) opened.add(step.target);
      } else if (step.do === "say") await say(send, step.alexa, step.text);
      else if (step.do === "alexa") await command(send, step.alexa, step.text);
      else await press(send, await findRoutine(send, step.text));
      return undefined;
    } catch (error) {
      return (error as Error).message.replace(/\.$/, "");
    }
  };
  for (let i = 0; i < steps.length;) {
    // Aparelhos seguidos mudam ao mesmo tempo, menos quando é o mesmo.
    const together = [steps[i]!];
    const names = new Set<string>();
    const nameOf = (step: Step) => (step.do === "device" ? plain(step.device) : undefined);
    if (nameOf(steps[i]!) !== undefined) {
      names.add(nameOf(steps[i]!)!);
      for (let next = steps[i + 1]; next !== undefined; next = steps[i + together.length]) {
        const name = nameOf(next);
        if (name === undefined || names.has(name)) break;
        names.add(name);
        together.push(next);
      }
    }
    for (const failure of await Promise.all(together.map(run))) if (failure !== undefined) failures.push(failure);
    i += together.length;
  }
  return { failures };
}
