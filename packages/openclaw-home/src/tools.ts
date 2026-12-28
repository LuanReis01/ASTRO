import { consumeApproval } from "@astro/policy";
import { ACCOUNTS, LABELS, type Account } from "./accounts.ts";
import type { Send } from "./connection.ts";
import { command, findDevice, readHome, say, setDevice, UnknownDevice } from "./home.ts";
import type { Synced } from "./service.ts";

export const TOOLS = ["astro_home_list", "astro_home_set", "astro_home_sync", "astro_home_say", "astro_home_alexa"];

export interface ToolSession {
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
}

/** As contas que trazem os aparelhos. */
export interface Sources {
  readonly sync: () => Promise<Synced>;
  /** Abre na página, nesta conversa, o quadro em que a pessoa liga a conta. */
  readonly open: (account: Account) => Promise<void>;
}

/** Liga-se ao Home Assistant, corre o pedido e desliga-se. */
export type Home = <T>(run: (send: Send) => Promise<T>) => Promise<T>;

const text = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const object = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: "object", additionalProperties: false, properties, required });
const echo = text("Nome da Alexa. Omita se só há uma");
const optional = (value: unknown) => (typeof value === "string" ? value : undefined);
const number = (value: unknown) => (typeof value === "number" ? value : undefined);

/** Um nome que não existe não pode pôr as contas a sincronizar sem parar. */
const SYNC_AGAIN_MS = 60_000;
let lastSync = 0;

export function createTools(home: Home, sources: Sources, session: ToolSession) {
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
      "Lista os aparelhos de casa com o estado de agora, as temperaturas medidas e as Alexas.",
      object({}, []),
      () => home(async (send) => {
        const { appliances, echoes, readings } = await readHome(send);
        return { devices: appliances, readings, alexas: echoes.map(({ name, available }) => ({ name, available })) };
      })),

    tool("astro_home_set", "Mudar um aparelho",
      "Liga, desliga ou muda uma luz, tomada, ventilador, cortina ou ar-condicionado. confirmed: false quer dizer que o pedido foi, mas o aparelho ainda não confirmou.",
      object({
        device: text("Nome ou id. Omita se só há uma lâmpada"),
        on: { type: "boolean", description: "true liga, abre ou muda. false desliga ou fecha" },
        level: { type: "number", minimum: 1, maximum: 100, description: "Brilho, velocidade ou abertura, em %" },
        color: text("#RRGGBB. Não use junto com kelvin"),
        kelvin: { type: "number", minimum: 1500, maximum: 9000, description: "Tom do branco: 2700 quente, 4000 neutro, 6500 frio" },
        temperature: { type: "number", description: "Ar-condicionado, em °C" },
        mode: text("Ar-condicionado: um dos modes da lista"),
      }, ["on"]),
      async (params, toolCallId) => {
        const approved = consumeApproval(session.runId, toolCallId);
        const wanted = optional(params["device"]);
        const change = () => home(async (send) => {
          const device = await findDevice(send, wanted);
          if (device.kind !== "light" && !approved) throw new Error(`Falta a autorização da pessoa para mexer em ${device.name}. Repita o pedido.`);
          return setDevice(send, device, {
            on: params["on"] === true, level: number(params["level"]), color: optional(params["color"]), kelvin: number(params["kelvin"]),
            temperature: number(params["temperature"]), mode: optional(params["mode"]),
          });
        });
        try {
          return await change();
        } catch (error) {
          // Pode ser um aparelho novo: procura-se antes de dizer que não existe.
          if (!(error instanceof UnknownDevice) || Date.now() - lastSync < SYNC_AGAIN_MS) throw error;
          lastSync = Date.now();
          const { fresh } = await sources.sync().catch(() => ({ fresh: [] }));
          if (!fresh.length) throw error;
          return change();
        }
      }),

    tool("astro_home_sync", "Sincronizar aparelhos",
      "Procura aparelhos novos nas contas ligadas e diz quais apareceram. Com link, abre na página o quadro em que a pessoa liga ou religa essa conta: só se ela pedir, ou aceitar.",
      object({ link: { type: "string", enum: ACCOUNTS, description: "smartlife ou alexa" } }, []),
      async (params) => {
        const account = params["link"] as Account | undefined;
        if (account !== undefined) {
          if (!ACCOUNTS.includes(account)) throw new Error("link é smartlife ou alexa.");
          await sources.open(account);
          return { opened: LABELS[account], next: "A pessoa termina no quadro que apareceu nesta conversa, na página do ASTRO. Não peça senhas nem códigos na conversa." };
        }
        lastSync = Date.now();
        const { accounts, fresh } = await sources.sync();
        const { appliances, echoes, others } = await home(readHome);
        return {
          accounts, new: fresh, devices: appliances.map(({ name, kind, available }) => ({ name, kind, available })), alexas: echoes.map(({ name }) => name),
          ...(others.length ? { cannot_control: others } : {}),
        };
      }),

    tool("astro_home_say", "Falar pela Alexa",
      "Diz uma frase em voz alta pela Alexa de casa. Só quando a pessoa pedir.",
      object({ alexa: echo, text: text("O que dizer, curto e natural", { maxLength: 500 }) }, ["text"]),
      async (params) => ({ said_on: await home((send) => say(send, optional(params["alexa"]), String(params["text"]))) })),

    tool("astro_home_alexa", "Mandar na Alexa",
      "Dá uma ordem à Alexa, como se a pessoa a tivesse dito: tocar música, volume, alarmes ou aparelhos que só ela controla. "
        + "Precisa da autorização da pessoa. Para o que estiver em astro_home_list use astro_home_set. Não devolve o que a Alexa respondeu.",
      object({ alexa: echo, command: text("A ordem, sem dizer \"Alexa\", na língua em que ela está configurada", { maxLength: 200 }) }, ["command"]),
      async (params, toolCallId) => {
        if (!consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização da pessoa para mandar na Alexa.");
        return { sent_to: await home((send) => command(send, optional(params["alexa"]), String(params["command"]))) };
      }),
  ];
}
