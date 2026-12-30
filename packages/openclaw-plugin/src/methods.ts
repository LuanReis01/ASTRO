import { decide, describe, describeAll, RULES } from "@astro/policy";
import { dispatchGatewayMethod } from "openclaw/plugin-sdk/gateway-method-runtime";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { eraseAll } from "./erase.ts";
import type { Gate } from "./gate.ts";
import type { LaterList } from "./later.ts";
import type { Pin, PinResult } from "./pin.ts";

interface Parts {
  readonly gate: Gate;
  readonly later: LaterList;
  readonly pin: Pin;
  /** Onde fica o pedido para apagar as conversas no próximo arranque. */
  readonly eraseMarker: string;
  /** Avisa as páginas abertas de que algo mudou. */
  readonly changed: () => void;
}

type Outcome = PinResult | { readonly ok: false; readonly reason: "gone" | "stopped" | "vm" } | { readonly ok: false; readonly reason: "failed"; readonly message: string };

/** O que `tools.invoke` responde. */
interface Invoked { readonly ok: boolean; readonly output?: { readonly details?: unknown }; readonly error?: { readonly message?: string } }

/**
 * O que os botões da página podem fazer: mexer no que ela mostra, e mais nada. O nível de cada um é o de sempre.
 * O que não está aqui pede-se na conversa.
 */
const BUTTONS: Readonly<Record<string, true | readonly string[]>> = {
  astro_memory_correct: true, astro_memory_forget: true, astro_procedure_forget: true,
  astro_tasks: ["add", "update"], astro_long: ["pause", "resume", "finish", "stop"], astro_agenda_cancel: true,
  astro_home_set: true, astro_home_routine: ["run", "delete"],
};
const isButton = (toolName: string, args: Readonly<Record<string, unknown>>) => {
  const actions = Object.hasOwn(BUTTONS, toolName) ? BUTTONS[toolName] : undefined;
  return actions === true || actions?.includes(String(args["action"])) === true;
};
/** O tempo de a página receber a resposta antes de o serviço reiniciar. */
const RESTART_MS = 1_500;
/** O que se faz na página não pertence a nenhuma conversa em especial. */
const PAGE = "agent:main:main";

/** Chama um método do Gateway com o acesso da página que fez o pedido. */
async function dispatch<T>(method: string, params: object): Promise<T> {
  const { ok, payload, error } = await dispatchGatewayMethod(method, params);
  if (!ok) throw new Error(error?.message ?? `${method} falhou`);
  return payload as T;
}

/** O que a página do dono usa para autorizar, parar e voltar a ligar. O modelo não chega aqui. */
export function registerMethods(api: OpenClawPluginApi, { gate, later, pin, eraseMarker, changed }: Parts): void {
  const method = (name: string, run: (params: Record<string, unknown>) => Promise<object>) =>
    api.registerGatewayMethod(name, async ({ params, respond }) => {
      try {
        respond(true, await run(params));
      } catch (error) {
        api.logger.error(`astro-policy: ${name}: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "Não foi possível concluir." });
      }
    }, { scope: "operator.admin" });

  method("astro.safety.get", async () => ({
    stopped: gate.stopped(),
    pin: pin.exists(),
    later: later.all().map(({ id, toolName, params, level, askedAt }) => ({ id, toolName, description: describeAll(params), level, askedAt })),
  }));

  /** Interrompe as respostas e os agentes a trabalhar. As ferramentas já estão travadas nesta altura. */
  const abortRuns = async () => {
    const { sessions } = await dispatch<{ sessions: ReadonlyArray<{ key: string; hasActiveRun?: boolean }> }>("sessions.list", { limit: 200 });
    const active = sessions.filter(({ hasActiveRun }) => hasActiveRun);
    const results = await Promise.allSettled(active.map(({ key }) => dispatch("sessions.abort", { key, clearQueued: true })));
    for (const result of results) if (result.status === "rejected") api.logger.warn(`astro-policy: uma resposta não parou: ${String(result.reason)}`);
  };
  method("astro.safety.stop", async () => {
    gate.stop();
    changed();
    await abortRuns().catch((error: unknown) => api.logger.warn(`astro-policy: ${String(error)}`));
    return { ok: true };
  });

  method("astro.safety.resume", async (params): Promise<Outcome> => {
    // Sem PIN criado não há segundo fator para pedir.
    const known = pin.exists() ? await pin.check(params["pin"]) : { ok: true } as const;
    if (!known.ok) return known;
    gate.resume();
    changed();
    return gate.stopped() ? { ok: false, reason: "vm" } : { ok: true };
  });

  method("astro.safety.pin", async (params): Promise<Outcome> => {
    const result = await pin.set(params["pin"], params["current"]);
    if (result.ok) changed();
    return result;
  });

  // A página mostra por inteiro o que a pessoa vai aprovar, como o texto de um e-mail.
  method("astro.approval.full", async (params) => ({ text: gate.pending(String(params["toolCallId"])) ?? null }));

  // Só destranca. Quem autoriza é a pessoa, a seguir, pelo caminho normal do OpenClaw.
  method("astro.approval.unlock", async (params): Promise<Outcome> => {
    const known = await pin.check(params["pin"]);
    if (!known.ok) return known;
    return gate.unlock(String(params["toolCallId"])) ? known : { ok: false, reason: "gone" };
  });

  const invoke = (name: string, args: object, sessionKey: string) => dispatch<Invoked>("tools.invoke", { name, args, sessionKey })
    .catch((reason: unknown): Invoked => ({ ok: false, error: { message: String(reason) } }));

  // Um botão da página corre a mesma ferramenta que o modelo usaria: o mesmo nível, o mesmo registo e o mesmo travão.
  // Carregar nele é a autorização do dono. O nível 3 pede ainda o PIN.
  method("astro.act", async (params): Promise<Outcome | { ok: true; details: unknown }> => {
    const toolName = String(params["tool"]);
    const args = params["args"];
    if (typeof args !== "object" || args === null || Array.isArray(args) || !isButton(toolName, args as Record<string, unknown>)) {
      return { ok: false, reason: "failed", message: "a página não pode fazer isto." };
    }
    if (gate.stopped()) return { ok: false, reason: "stopped" };
    const call = { toolName, params: args as Record<string, unknown> };
    if (decide(call, RULES, false).level === 3) {
      const known = await pin.check(params["pin"]);
      if (!known.ok) return known;
    }
    gate.grant(call, "page");
    const { ok, output, error } = await invoke(toolName, args, PAGE);
    return ok ? { ok, details: output?.details } : { ok, reason: "failed", message: error?.message ?? "sem explicação" };
  });

  // Só a página, com o PIN: o modelo não tem como pedir isto.
  method("astro.data.erase", async (params): Promise<Outcome | { ok: true; left: string[] }> => {
    const known = await pin.check(params["pin"]);
    if (!known.ok) return known;
    api.logger.info("astro-policy: a pessoa mandou apagar tudo");
    const left = await eraseAll({
      abort: () => abortRuns().catch((error: unknown) => api.logger.warn(`astro-policy: ${String(error)}`)),
      dispatch: (name) => dispatch(name, {}), marker: eraseMarker,
    });
    later.clear();
    if (left.length) api.logger.error(`astro-policy: por apagar: ${left.join(", ")}`);
    // O systemd volta a abrir o serviço, e antes disso as conversas desaparecem do disco.
    setTimeout(() => process.kill(process.pid, "SIGTERM"), RESTART_MS);
    return { ok: true, left };
  });

  method("astro.later.decide", async (params): Promise<Outcome> => {
    const request = later.get(params["id"]);
    if (!request) return { ok: false, reason: "gone" };
    const { id, toolName, sessionKey } = request;
    const what = `${toolName} ${describe(request.params)}`;
    if (params["decision"] !== "allow") {
      if (later.take(id)) later.note(sessionKey, `Recusado: ${what}.`);
      changed();
      return { ok: true };
    }
    if (gate.stopped()) return { ok: false, reason: "stopped" };
    if (request.level === 3) {
      const known = await pin.check(params["pin"]);
      if (!known.ok) return known;
    }
    // Sai da lista antes de correr: dois toques, ou dois aparelhos, não o fazem duas vezes.
    if (!later.take(id)) return { ok: false, reason: "gone" };
    changed();
    gate.grant(request);
    const { ok, error } = await invoke(toolName, request.params, sessionKey);
    const message = error?.message ?? "sem explicação";
    later.note(sessionKey, ok ? `Autorizado mais tarde, e já feito: ${what}.` : `Autorizado mais tarde, mas falhou (${message}): ${what}.`);
    return ok ? { ok } : { ok, reason: "failed", message };
  });
}
