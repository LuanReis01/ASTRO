import type { Alert } from "./alerts.ts";

/**
 * Como outro plugin do ASTRO avisa os dispositivos. Cada plugin leva a sua cópia deste módulo,
 * por isso a função fica no processo e não no módulo.
 */
export type { Alert };
export type SendAlert = (alert: Alert) => Promise<unknown>;
const KEY = Symbol.for("astro.agenda.alert");
const shared = globalThis as { [KEY]?: SendAlert | undefined };

export function offerAlert(send: SendAlert | undefined): void { shared[KEY] = send; }

/** Não faz nada se a agenda não estiver a correr. */
export async function askAlert(alert: Alert): Promise<void> { await shared[KEY]?.(alert); }
