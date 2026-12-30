import { routeTo } from "./chain.ts";
import { classify, unrelated } from "./classify.ts";

export interface Route {
  readonly providerOverride: string;
  readonly modelOverride: string;
  readonly fallbacksOverride: string[];
}

/** Depois deste tempo parada, a conversa volta aos modelos gratuitos. */
const STAY_MS = 10 * 60_000;
const MAX_SESSIONS = 500;

export function createRouter(complex: string, now: () => number = Date.now) {
  // Um trabalho difícil não passa em silêncio para um modelo mais fraco.
  const route = routeTo(complex);
  const working = new Map<string, { at: number; job: string; read: boolean }>();

  return {
    /** O que um agente usa sempre. */
    complex: route,
    /**
     * Devolve o desvio para o modelo complexo, ou nada para seguir a configuração. Ler um documento
     * ou uma foto acabados de enviar é uma análise, diga a mensagem o que disser.
     */
    route(session: string, message: string, withDocuments = false): Route | undefined {
      const asked = classify(message);
      const kind = withDocuments && asked !== "free" ? "complex" : asked;
      if (kind === "everyday") return undefined;
      if (kind === "free") working.delete(session);
      const last = working.get(session);
      const busy = last !== undefined && now() - last.at < STAY_MS;
      // Como no dia a dia: responde o gratuito, e o trabalho continua à espera, sem ganhar mais tempo.
      // Depois de um documento não: "quando vence a fatura?" pode ser sobre ele, e só o Claude o leu.
      if (kind === "sticky" && busy && !last.read && unrelated(message, last.job)) return undefined;
      working.delete(session);
      if (kind === "free" || (kind === "sticky" && !busy)) return undefined;
      const before = kind === "sticky" ? last : undefined;
      working.set(session, { at: now(), job: `${before?.job ?? ""}\n${message}`.slice(-2000), read: withDocuments || (before?.read ?? false) });
      if (working.size > MAX_SESSIONS) working.delete(working.keys().next().value!);
      return route;
    },
    forget(session: string) { working.delete(session); },
  };
}
