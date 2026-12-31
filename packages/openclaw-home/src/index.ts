import { askAlert } from "@astro/openclaw-agenda/bridge";
import { allowedByPolicy, isMine, keepUndo, offerPrepare, personSaid } from "@astro/policy";
import { createExposure } from "@astro/memory/exposure";
import { Habits } from "@astro/memory/habits";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { takePicture } from "./camera.ts";
import { HOME_URL, withHome } from "./connection.ts";
import { Door } from "./door.ts";
import { createGuard } from "./guard.ts";
import { findDevice, findRoutine, press, readHome, type Appliance } from "./home.ts";
import { AccountsClient } from "./service.ts";
import { Newcomers, newsOf } from "./newcomers.ts";
import { keyOf, Routines, type Routine } from "./routines.ts";
import { ordersDone, outcomeOf, Shortcut } from "./shortcut.ts";
import { mendSteps, runSteps } from "./steps.ts";
import { createTools, keepDevice, TOOLS, type RoutineBook } from "./tools.ts";

/** O OpenClaw pode carregar o plugin mais do que uma vez no mesmo processo. */
const KEY = Symbol.for("astro.home.token");
const shared = globalThis as { [KEY]?: string };

const TICK_MS = 5_000;
const NEWCOMERS_MS = 20_000;
const MOST_SAID = 20;
/** O Smart Life avisa logo de um aparelho novo. Isto é para quando esse aviso se perde. A Alexa já é relida pelo Home Assistant. */
const RESYNC_MS = 3 * 60 * 60_000;

/** Lê o acesso e tira-o do ambiente, para os programas que o Gateway abre não o herdarem. */
function takeToken(): string | undefined {
  const token = process.env["ASTRO_HOME_TOKEN"];
  delete process.env["ASTRO_HOME_TOKEN"];
  if (token) shared[KEY] = token;
  return shared[KEY];
}

export default definePluginEntry({
  id: "astro-home",
  name: "ASTRO Home",
  description: "Controla os aparelhos de casa e fala pela Alexa, através do Home Assistant",
  register(api) {
    const token = takeToken();
    const url = process.env["ASTRO_HOME_URL"] ?? HOME_URL;
    const method = (run: () => Promise<object>) => api.registerGatewayMethod("astro.home.get", async ({ respond }) => {
      try {
        respond(true, await run());
      } catch (error) {
        api.logger.warn(`astro-home: a página não leu a casa: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "A casa não respondeu." });
      }
    }, { scope: "operator.admin" });
    // Sem a casa instalada, o modelo nem vê as ferramentas.
    if (!token) return method(async () => ({ installed: false }));
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-home: falta a variável ASTRO_DATABASE_URL");
    const pool = new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 3_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-home: ${error.message}`));
    const { isExposed } = createExposure(pool);

    const home = <T>(run: Parameters<typeof withHome<T>>[2]) => withHome(url, token, run);
    const accounts = new AccountsClient(process.env["ASTRO_HOME_SOCKET"] ?? "/run/astro-casa-contas.sock");
    const door = new Door(accounts);
    door.register(api);
    const resync = () => accounts.sync("smartlife");
    const newcomers = new Newcomers(pool, home, resync, () => allowedByPolicy({ toolName: "astro_home_sync", params: {} }));

    const zone = api.config.agents?.defaults?.userTimezone;
    if (!zone) throw new Error("astro-home: falta agents.defaults.userTimezone");
    const routines = new Routines(pool, zone);
    const habits = new Habits(pool, zone);
    /** Com `runId`, foi a pessoa que a pediu, e pode mandar desfazer. À hora marcada, "isso" não é a rotina. */
    const perform = async ({ name, steps }: Routine, runId?: string) => {
      if (runId !== undefined && steps.some((step) => step.do !== "device" && step.do !== "pc")) {
        keepUndo({ kind: "home", runId, what: `o que a rotina "${name}" pediu à Alexa`, why: "só com outra ordem à Alexa." });
      }
      const changed = runId === undefined ? undefined : (before: Appliance) => keepDevice(home, before, runId);
      const pc = steps.filter((step) => step.do === "pc");
      const noHouse = () => Promise.reject(new Error("a casa não respondeu"));
      let reached = false;
      // O PC não depende da casa: sem ela, faz-se na mesma o que é dele.
      const { failures } = pc.length === steps.length ? await runSteps(noHouse, pc, undefined, runId)
        : await home((send) => { reached = true; return runSteps(send, steps, changed, runId); })
          .catch(async () => ({ failures: ["a casa não respondeu", ...(reached ? [] : (await runSteps(noHouse, pc, undefined, runId)).failures)] }));
      await routines.ran(name, failures).catch((error: unknown) => api.logger.warn(`astro-home: ${String(error)}`));
      return { name, failures };
    };
    const book: RoutineBook = {
      list: () => routines.list(), save: (routine) => routines.save(routine), remove: (name) => routines.remove(name),
      run: async (name, runId) => {
        const saved = await routines.get(name);
        if (saved) return perform(saved, runId);
        return home(async (send) => {
          const routine = await findRoutine(send, name).catch(() => undefined);
          if (!routine) return undefined;
          await press(send, routine);
          if (runId !== undefined) keepUndo({ kind: "home", runId, what: `correr a rotina "${routine.name}" da Alexa`, why: "só com outra ordem à Alexa." });
          return { name: routine.name, failures: [] };
        });
      },
    };

    // Para a página do dono. Mexer nos aparelhos passa pela política, como quando é o modelo a pedir.
    method(async () => {
      // Sem a base de dados, os aparelhos veem-se na mesma.
      const [house, saved] = await Promise.all([home(readHome), routines.list().catch(() => undefined)]);
      return {
        installed: true, cameras: house.cameras, devices: house.appliances, readings: house.readings, others: house.others,
        alexas: house.echoes.map(({ name, available }) => ({ name, available })),
        routines: saved?.map(({ name, steps, time, days, lastAt, lastFailures }) => ({ name, steps, time, days, lastAt: lastAt?.getTime() ?? null, lastFailures })) ?? null,
      };
    });

    // Só o dono, na página, com um toque: o modelo não tem ferramenta para isto. Conta para o registo e o travão.
    api.registerGatewayMethod("astro.home.camera", async ({ params, respond }) => {
      try {
        const id = String(params["id"] ?? "");
        if (!allowedByPolicy({ toolName: "astro_home_camera", params: { device: id } })) throw new Error("a política não deixou");
        respond(true, await home((send) => takePicture(url, token, send, id)));
      } catch (error) {
        api.logger.warn(`astro-home: a câmera não respondeu: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "A câmera não respondeu." });
      }
    }, { scope: "operator.admin" });

    /** As palavras da pessoa em cada pedido, só enquanto ele corre. */
    const said = new Map<string, string>();
    /** E as últimas de cada conversa, para acertar uma rotina antes de lhe pedir a autorização. */
    const latest = new Map<string, string>();
    offerPrepare("astro_home_routine", async (params, sessionKey) => {
      const steps = params["steps"];
      return params["action"] === "save" && Array.isArray(steps) ? { params: { ...params, steps: mendSteps(steps, latest.get(sessionKey ?? "")) } } : undefined;
    });
    api.on("before_prompt_build", (event, context) => {
      if (!context.runId) return undefined;
      said.set(context.runId, personSaid(event, context));
      if (said.size > MOST_SAID) said.delete(said.keys().next().value!);
      if (context.sessionKey) {
        latest.delete(context.sessionKey);
        latest.set(context.sessionKey, personSaid(event, context));
        if (latest.size > MOST_SAID) latest.delete(latest.keys().next().value!);
      }
      return undefined;
    });

    api.registerTool({
      contextVersion: 2,
      create: ({ senderIsOwner, sessionKey, runId, assertInvocationCurrent }) => senderIsOwner === true
        ? createTools(home, {
          sync: () => accounts.sync(),
          linked: accounts.linked,
          welcome: () => newcomers.welcome(true),
          open: async (account) => {
            if (sessionKey === undefined) throw new Error("Só dá para ligar uma conta a partir da página do ASTRO.");
            await door.open(account, sessionKey);
          },
        }, book, { runId, assertCurrent: assertInvocationCurrent, said: () => said.get(runId ?? ""), touched: (id) => shortcut.touched(id) })
        : null,
    }, { names: TOOLS });

    // Sem a base de dados não se sabe o que a conversa leu, e as luzes não podem deixar de obedecer: pergunta-se só pelo resto.
    const guard = createGuard((sessionId) => isExposed(sessionId).catch(() => true), (name) => home((send) => findDevice(send, name)));
    api.on("before_tool_call", (event, context) => guard({
      toolName: event.toolName, params: event.params, toolCallId: event.toolCallId, runId: event.runId ?? context.runId, sessionId: context.sessionId,
    }));

    const shortcut = new Shortcut(home, (toolName, params, runId) => allowedByPolicy({ toolName, params, runId }), async (name, allowed, runId) => {
      const saved = await routines.get(name);
      return saved && allowed() ? perform(saved, runId) : undefined;
    });
    api.on("before_agent_reply", async (event, { runId }) => {
      if (isMine(runId)) shortcut.expect(runId);
      const text = await shortcut.reply(event.cleanedBody, runId);
      if (text === undefined) return undefined;
      // O modelo não chega a ver esta ordem, por isso conta-se aqui. Não se espera: a luz já respondeu.
      void habits.hear(event.cleanedBody).catch((error: unknown) => api.logger.warn(`astro-home: ${String(error)}`));
      return { handled: true, reply: { text } };
    }, { eligibleTriggers: ["user"] });
    // O OpenClaw esconde do modelo as respostas que não são dele. Sem este aviso, veria uma ordem por cumprir e podia repeti-la.
    api.on("before_prompt_build", async ({ messages }) => {
      const names = await routines.list().catch(() => []);
      const done = ordersDone(messages, new Set(names.map(({ name }) => keyOf(name))));
      return done.length ? { prependContext: `Você já cumpriu e respondeu, antes desta mensagem: ${done.map((one) => JSON.stringify(one)).join(", ")}. Não repita.` } : undefined;
    });

    const warn = (error: unknown) => api.logger.warn(`astro-home: ${error instanceof Error ? error.message : String(error)}`);
    const tell = (title: string, text: string) => askAlert({ title, text, spoken: text, sessionKey: undefined }).catch(warn);
    const onTime = async () => {
      for (const routine of await routines.due()) {
        const { name, late } = routine;
        // O travão e o registo contam também para o que corre sozinho.
        const failures = late ? ["o ASTRO estava parado à hora marcada, por isso não correu"]
          : !allowedByPolicy({ toolName: "astro_home_routine", params: { action: "run" } }) ? ["o travão de emergência está puxado, por isso não correu"]
          : undefined;
        if (failures) await routines.ran(name, failures);
        const result = failures ?? (await perform(routine)).failures;
        if (result.length === 0) continue;
        const body = failures ? `Rotina ${name}: ${failures[0]}.` : outcomeOf(name, result);
        await tell("Rotina da casa", body);
      }
    };
    api.registerService({
      id: "astro-home", apiVersion: 2,
      start: ({ scheduler }) => { scheduler.schedule({ id: "rotinas", delayMs: 0, everyMs: TICK_MS, run: onTime });
        scheduler.schedule({ id: "aparelhos", delayMs: 0, everyMs: NEWCOMERS_MS, run: async () => {
          // Com a casa a reiniciar, falha e volta a tentar daqui a pouco.
          const found = await newcomers.watch().catch(() => undefined);
          if (found) await tell("Aparelho novo", newsOf(found));
        } });
        scheduler.schedule({ id: "smartlife", delayMs: RESYNC_MS, everyMs: RESYNC_MS, run: () => resync().then(() => undefined, warn) });
      },
      stop: () => pool.end(),
    });
  },
});
