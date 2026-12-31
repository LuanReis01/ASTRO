import { PC_STEPS } from "@astro/openclaw-pc/bridge";
import { consumeApproval, keepUndo } from "@astro/policy";
import { ACCOUNTS, LABELS, type Account } from "./accounts.ts";
import type { Send } from "./connection.ts";
import { command, findDevice, plain, readHome, restore, say, setDevice, UnknownDevice, type Appliance } from "./home.ts";
import type { Welcome } from "./newcomers.ts";
import type { Routine } from "./routines.ts";
import type { Synced } from "./service.ts";
import { changeOf, readSteps, type Step } from "./steps.ts";

export const TOOLS = ["astro_home_list", "astro_home_set", "astro_home_sync", "astro_home_say", "astro_home_alexa", "astro_home_routine"];

export interface ToolSession {
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
  /** O que a pessoa disse neste pedido. */
  readonly said?: () => string | undefined;
  /** Mexeu neste aparelho. */
  readonly touched?: (id: string) => void;
}

/** As contas que trazem os aparelhos. */
export interface Sources {
  readonly sync: () => Promise<Synced>;
  /** Que contas estão ligadas e a responder. */
  readonly linked: () => Promise<Readonly<Record<Account, boolean>>>;
  /** Dá os aparelhos novos como conhecidos e manda a Alexa procurar os do Smart Life. */
  readonly welcome: () => Promise<Welcome | undefined>;
  /** Abre na página, nesta conversa, o quadro em que a pessoa liga a conta. */
  readonly open: (account: Account) => Promise<void>;
}

/** As rotinas guardadas e quem as corre. */
export interface RoutineBook {
  readonly list: () => Promise<Routine[]>;
  readonly save: (routine: { name: string; steps: readonly Step[]; time?: string | undefined; days?: readonly number[] | undefined }) => Promise<Routine>;
  readonly remove: (name: string) => Promise<boolean>;
  /** Corre uma rotina do ASTRO ou, se não houver, a da aplicação Alexa com esse nome. Nada, se não há nenhuma. */
  readonly run: (name: string, runId?: string) => Promise<{ name: string; failures: readonly string[] } | undefined>;
}

/** Liga-se ao Home Assistant, corre o pedido e desliga-se. */
export type Home = <T>(run: (send: Send) => Promise<T>) => Promise<T>;

/** Guarda como o aparelho estava, para a pessoa poder dizer "desfaz isso". */
export const keepDevice = (home: Home, before: Appliance, runId: string | undefined) => keepUndo({
  kind: "home", runId, what: `mudar ${before.name}`, ...(before.kind === "light" && { free: true }), undo: () => home((send) => restore(send, before)),
});

const text = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const object = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: "object", additionalProperties: false, properties, required });
const echo = text("Nome da Alexa. Omita se só há uma");
const optional = (value: unknown) => (typeof value === "string" ? value : undefined);
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
/** O que se pode mudar num aparelho. */
const CHANGE = {
  on: { type: "boolean", description: "true liga, abre ou muda. false desliga ou fecha" },
  level: { type: "number", minimum: 1, maximum: 100, description: "Brilho, velocidade ou abertura, em %" },
  color: text("#RRGGBB. Não use junto com kelvin"),
  kelvin: { type: "number", minimum: 1500, maximum: 9000, description: "Tom do branco: 2700 quente, 4000 neutro, 6500 frio" },
  temperature: { type: "number", description: "Ar-condicionado, em °C" },
  mode: text("Ar-condicionado: um dos modes da lista"),
};

/** "Liga outra vez o Smart Life", "troca a conta da Alexa": só assim se liga de novo uma conta que está a funcionar. */
export function wantsRelink(said: string | undefined): boolean {
  const text = plain(said ?? "");
  return /smart ?life|alexa|amazon|conta(?!\p{L})/u.test(text)
    && /relig|reconect|(?:lig|conect)\p{L}*(?!\p{L}).*(?:outra vez|de novo|novamente)|(?:outra|nova|troc\p{L}*|mud\p{L}*)(?: a| de| da)? conta(?!\p{L})/u.test(text);
}

/** Um nome que não existe não pode pôr as contas a sincronizar sem parar. */
const SYNC_AGAIN_MS = 60_000;
let lastSync = 0;

const present = ({ name, steps, time, days, lastAt, lastFailures }: Routine) => ({
  name, steps, ...(time ? { time, days: days.length === 7 ? "every day" : days.map((day) => WEEK[day - 1]) } : {}),
  ...(lastAt ? { last_run: lastAt, ...(lastFailures.length ? { last_failures: lastFailures } : {}) } : {}),
});

export function createTools(home: Home, sources: Sources, book: RoutineBook, session: ToolSession) {
  /** Uma rotina só do PC guarda-se mesmo com a casa em baixo. */
  const readAll = (given: unknown) => (Array.isArray(given) && given.length > 0 && given.every((one) => (one as { do?: unknown } | null)?.do === "pc")
    ? readSteps(() => Promise.reject(new Error("a casa não respondeu")), given) : home((send) => readSteps(send, given)));
  const cannot = (what: string, why: string) => keepUndo({ kind: "home", runId: session.runId, what, why });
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
      "Lista os aparelhos de casa com o estado de agora, as temperaturas medidas, as Alexas e as câmeras. A imagem de uma câmera só a pessoa a vê, na página, em Dispositivos.",
      object({}, []),
      () => home(async (send) => {
        const { appliances, echoes, cameras, readings } = await readHome(send);
        return { devices: appliances, ...(cameras.length ? { cameras: cameras.map(({ id: _, ...one }) => one) } : {}), readings, alexas: echoes.map(({ name, available }) => ({ name, available })) };
      })),

    tool("astro_home_set", "Mudar um aparelho",
      "Liga, desliga ou muda uma luz, tomada, ventilador, cortina ou ar-condicionado. confirmed: false quer dizer que o pedido foi, mas o aparelho ainda não confirmou.",
      object({
        device: text("Nome ou id. Omita se só há uma lâmpada"),
        ...CHANGE,
      }, ["on"]),
      async (params, toolCallId) => {
        const approved = consumeApproval(session.runId, toolCallId);
        const wanted = optional(params["device"]);
        const change = () => home(async (send) => {
          const device = await findDevice(send, wanted);
          if (device.kind !== "light" && !approved) throw new Error(`Falta a autorização da pessoa para mexer em ${device.name}. Repita o pedido.`);
          const done = await setDevice(send, device, changeOf(params));
          session.touched?.(device.id);
          keepDevice(home, device, session.runId);
          return done;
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
      "Procura aparelhos novos nas contas ligadas, diz quais apareceram e manda a Alexa procurar também (alexa_search). Um aparelho novo procura-se sem link. Com link, abre na página o quadro para ligar uma conta que não está ligada.",
      object({ link: { type: "string", enum: ACCOUNTS, description: "smartlife ou alexa" } }, []),
      async (params) => {
        const account = params["link"] as Account | undefined;
        if (account !== undefined) {
          if (!ACCOUNTS.includes(account)) throw new Error("link é smartlife ou alexa.");
        }
        // Com a conta a funcionar, os aparelhos novos entram sem código nem QR: o que há a fazer é procurá-los.
        const already = account !== undefined && !wantsRelink(session.said?.()) && (await sources.linked())[account];
        if (account !== undefined && !already) {
          await sources.open(account);
          return { opened: LABELS[account], next: "A pessoa termina no quadro que apareceu nesta conversa, na página do ASTRO. Não peça senhas nem códigos na conversa." };
        }
        lastSync = Date.now();
        const { accounts, fresh } = await sources.sync();
        const welcome = await sources.welcome();
        const { appliances, echoes, cameras, others } = await home(readHome);
        return {
          ...(already ? { already_linked: LABELS[account!] } : {}), accounts, new: welcome?.devices.length ? welcome.devices.map(({ name }) => name) : fresh, ...(welcome?.back ? { back_online: welcome.back } : {}), alexa_search: welcome?.alexa ?? "failed", devices: appliances.map(({ name, kind, available }) => ({ name, kind, available })), alexas: echoes.map(({ name }) => name),
          ...(cameras.length ? { cameras: cameras.map(({ name }) => name) } : {}),
          ...(others.length ? { cannot_control: others } : {}),
        };
      }),

    tool("astro_home_say", "Falar pela Alexa",
      "Diz uma frase em voz alta pela Alexa de casa. Só quando a pessoa pedir.",
      object({ alexa: echo, text: text("O que dizer, curto e natural", { maxLength: 500 }) }, ["text"]),
      async (params) => {
        const said_on = await home((send) => say(send, optional(params["alexa"]), String(params["text"])));
        cannot("falar pela Alexa", "já foi dito.");
        return { said_on };
      }),

    tool("astro_home_alexa", "Mandar na Alexa",
      "Dá uma ordem à Alexa, como se a pessoa a tivesse dito: tocar música, volume, alarmes ou aparelhos que só ela controla. "
        + "Precisa da autorização da pessoa. Para o que estiver em astro_home_list use astro_home_set. Não devolve o que a Alexa respondeu.",
      object({ alexa: echo, command: text("A ordem, sem dizer \"Alexa\", na língua em que ela está configurada", { maxLength: 200 }) }, ["command"]),
      async (params, toolCallId) => {
        if (!consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização da pessoa para mandar na Alexa.");
        const sent_to = await home((send) => command(send, optional(params["alexa"]), String(params["command"])));
        cannot("mandar na Alexa", "só com outra ordem à Alexa.");
        return { sent_to };
      }),

    tool("astro_home_routine", "Rotinas da casa e do PC",
      "Rotinas do ASTRO: vários passos com um nome, em casa e no PC, que correm quando a pessoa diz o nome, ou sozinhas à hora marcada. save cria ou substitui, com todos os passos, e a pessoa autoriza. "
        + "run corre também as rotinas da aplicação Alexa. Não cria rotinas na aplicação Alexa.",
      object({
        action: { type: "string", enum: ["list", "save", "run", "delete"] },
        name: text("Como a pessoa a chama: \"Boa noite\"", { maxLength: 60 }),
        steps: {
          type: "array", minItems: 1, maxItems: 12, description: "Só em save, por ordem",
          items: object({
            do: text("device: muda um aparelho. say: diz text na Alexa. alexa: dá a ordem text à Alexa, como tocar música. alexa_routine: corre a rotina text da aplicação Alexa. pc: faz action no PC, como em astro_pc. \"Abre o Word à esquerda\" são dois passos, open e window", { enum: ["device", "say", "alexa", "alexa_routine", "pc"] }),
            device: text("Nome do aparelho"), text: text("Para say, alexa e alexa_routine"), alexa: echo, ...CHANGE,
            action: { type: "string", enum: PC_STEPS }, target: text("Em pc: aplicação; em open, também site ou pasta"),
            place: { type: "string", enum: ["minimize", "maximize", "restore", "left", "right", "front", "monitor"] }, monitor: { type: "integer" },
            volume: { type: "integer", minimum: 0, maximum: 100 }, media: { type: "string", enum: ["play_pause", "next", "previous"] },
          }, []),
        },
        time: text("HH:MM, hora local, para correr sozinha. Omita se é só a pedido"),
        days: { type: "array", items: { type: "string", enum: WEEK }, description: "Com time. Omita para todos os dias" },
      }, ["action"]),
      async (params, toolCallId) => {
        const action = params["action"];
        if (action === "list") {
          const [routines, inAlexa] = await Promise.all([book.list(), home(readHome).then(({ routines }) => routines.map(({ name }) => name))]);
          return { routines: routines.map(present), alexa_routines: inAlexa };
        }
        if (!consumeApproval(session.runId, toolCallId)) throw new Error("Falta a autorização da pessoa para mexer nas rotinas.");
        const name = optional(params["name"])?.trim();
        if (!name) throw new Error("Falta o nome da rotina.");
        if (action === "save") {
          const days = Array.isArray(params["days"]) ? params["days"].map((day) => WEEK.indexOf(String(day)) + 1).filter(Boolean) : undefined;
          const saved = await book.save({ name, steps: await readAll(params["steps"]), time: optional(params["time"]), days });
          cannot(`guardar a rotina "${name}"`, "para a tirar, apague-a.");
          return { saved: present(saved) };
        }
        if (action === "delete") {
          if (!(await book.remove(name))) throw new Error("Não há nenhuma rotina do ASTRO com esse nome.");
          cannot(`apagar a rotina "${name}"`, "é preciso guardá-la de novo, com os passos.");
          return { deleted: name };
        }
        const ran = action === "run" ? await book.run(name, session.runId) : undefined;
        if (!ran) throw new Error("Não há nenhuma rotina com esse nome. Veja a lista.");
        return { ran: ran.name, ...(ran.failures.length ? { failures: ran.failures } : {}) };
      }),
  ];
}
