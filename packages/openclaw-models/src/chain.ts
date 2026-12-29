import type { Route } from "./router.ts";

const FIRST_MS = 10 * 60_000;
/** Na VM uma recusa por falta de quota custa 0,4 segundos: vale a pena voltar cedo ao modelo rápido. */
const LONGEST_MS = 30 * 60_000;

/** O modelo, separado do fornecedor. */
export const routeTo = (model: string, fallbacks: string[] = []): Route => {
  const slash = model.indexOf("/");
  return { providerOverride: model.slice(0, slash), modelOverride: model.slice(slash + 1), fallbacksOverride: fallbacks };
};

/**
 * Os modelos do dia a dia, por ordem. Tentar um que já recusou atrasa cada resposta, e o limite
 * gratuito pode demorar horas a voltar: fica de fora 10 minutos, depois 20, e daí em diante 30.
 */
export function createChain(models: readonly string[], now: () => number = Date.now) {
  const resting = new Map<string, { until: number; wait: number }>();
  const rests = (model: string) => now() < (resting.get(model)?.until ?? 0);
  return {
    refused(model: string): void {
      if (!models.includes(model) || rests(model)) return;
      const wait = Math.min((resting.get(model)?.wait ?? FIRST_MS / 2) * 2, LONGEST_MS);
      resting.set(model, { until: now() + wait, wait });
    },
    /** Os que estão de fora agora. */
    resting: () => models.filter(rests),
    answered(model: string): void { resting.delete(model); },
    /** Os que ainda respondem, por ordem. */
    able: () => models.filter((model) => !rests(model)),
    /** O caminho sem os que estão de fora. Nada, se for para seguir a configuração. */
    route(): Route | undefined {
      const able = models.filter((model) => !rests(model));
      return able.length === models.length || !able[0] ? undefined : routeTo(able[0], able.slice(1));
    },
  };
}
