/** Onde fica a conta, para reiniciar o ASTRO não a pôr a zero. */
export interface Shelf {
  lookup(day: string): Promise<number | undefined>;
  register(day: string, used: number): Promise<void>;
}

/** O dia da pessoa: a conta recomeça à meia-noite dela, e não à de Londres ou à do servidor. */
export const dayIn = (zone: string) => {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: zone });
  return (now: number) => format.format(now);
};

/**
 * Quantas perguntas por dia podem passar para o plano Pro por iniciativa do ASTRO. O Pro é partilhado com
 * o resto do que a pessoa faz no Claude, por isso há um máximo. O que ela pede ao Pro não conta aqui.
 */
export function createBudget(limit: number, shelf: Shelf, dayOf: (now: number) => string, now: () => number = Date.now) {
  let day = "";
  let used = 0;
  /** Lê a conta guardada quando o dia muda ou o ASTRO arranca. Sem a conseguir ler, conta a partir do que sabe. */
  const today = async () => {
    const current = dayOf(now());
    if (current === day) return;
    const saved = await shelf.lookup(current).catch(() => undefined);
    // Outra pergunta pode ter chegado aqui primeiro, e já ter contado.
    if (current === day) return;
    [day, used] = [current, saved ?? 0];
  };
  return {
    /** Gasta uma, se ainda houver. */
    async take(): Promise<boolean> {
      await today();
      if (used >= limit) return false;
      used += 1;
      await shelf.register(day, used).catch(() => undefined);
      return true;
    },
    /** As de hoje, para o relatório. Antes da primeira do dia ainda não se leu a conta. */
    used: () => ({ used: dayOf(now()) === day ? used : 0, limit }),
    load: today,
  };
}
