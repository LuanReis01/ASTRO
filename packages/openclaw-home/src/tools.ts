import { consumeApproval } from "@astro/policy";
import type { Send } from "./connection.ts";
import { command, readHome, say, setLight } from "./home.ts";

export const TOOLS = ["astro_home_list", "astro_home_light", "astro_home_say", "astro_home_alexa"];

export interface ToolSession {
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
}

/** Liga-se ao Home Assistant, corre o pedido e desliga-se. */
export type Home = <T>(run: (send: Send) => Promise<T>) => Promise<T>;

const text = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const object = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: "object", additionalProperties: false, properties, required });
const echo = text("Nome da Alexa. Omita se só há uma");
const optional = (value: unknown) => (typeof value === "string" ? value : undefined);
const number = (value: unknown) => (typeof value === "number" ? value : undefined);

export function createTools(home: Home, session: ToolSession) {
  const tool = (
    name: string, label: string, description: string, parameters: object,
    run: (params: Record<string, unknown>, toolCallId: string) => Promise<unknown>,
  ) => ({
    name, label, description, parameters,
    catalogMode: "direct-only" as const,
    async execute(toolCallId: string, params: unknown) {
      session.assertCurrent();
      const details = await run((params ?? {}) as Record<string, unknown>, toolCallId);
      return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
    },
  });

  return [
    tool("astro_home_list", "Ver a casa",
      "Lista as lâmpadas de casa, com o estado de agora, e as Alexas.",
      object({}, []),
      () => home(async (send) => {
        const { lights, echoes } = await readHome(send);
        return { lights, alexas: echoes.map(({ name, available }) => ({ name, available })) };
      })),

    tool("astro_home_light", "Mudar uma lâmpada",
      "Acende, apaga ou muda uma lâmpada de casa. confirmed: false quer dizer que o pedido foi, mas a lâmpada ainda não confirmou.",
      object({
        light: text("Nome ou id da lâmpada. Omita se só há uma"),
        on: { type: "boolean", description: "true acende ou muda. false apaga" },
        brightness: { type: "number", minimum: 1, maximum: 100, description: "Brilho em %" },
        color: text("#RRGGBB. Não use junto com kelvin"),
        kelvin: { type: "number", minimum: 1500, maximum: 9000, description: "Tom do branco: 2700 quente, 4000 neutro, 6500 frio" },
      }, ["on"]),
      (params) => home((send) => setLight(send, optional(params["light"]), {
        on: params["on"] === true, brightness: number(params["brightness"]), color: optional(params["color"]), kelvin: number(params["kelvin"]),
      }))),

    tool("astro_home_say", "Falar pela Alexa",
      "Diz uma frase em voz alta pela Alexa de casa. Só quando a pessoa pedir.",
      object({ alexa: echo, text: text("O que dizer, curto e natural", { maxLength: 500 }) }, ["text"]),
      async (params) => ({ said_on: await home((send) => say(send, optional(params["alexa"]), String(params["text"]))) })),

    tool("astro_home_alexa", "Mandar na Alexa",
      "Dá uma ordem à Alexa, como se a pessoa a tivesse dito: tocar música, volume, alarmes ou aparelhos que só ela controla. "
        + "Precisa da autorização da pessoa. Para lâmpadas use astro_home_light. Não devolve o que a Alexa respondeu.",
      object({ alexa: echo, command: text("A ordem, sem dizer \"Alexa\", na língua em que ela está configurada", { maxLength: 200 }) }, ["command"]),
      async (params, toolCallId) => {
        if (!consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização da pessoa para mandar na Alexa.");
        return { sent_to: await home((send) => command(send, optional(params["alexa"]), String(params["command"]))) };
      }),
  ];
}
