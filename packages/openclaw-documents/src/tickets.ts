import { randomBytes } from "node:crypto";

const LIFE_MS = 60_000;
const MAX = 200;

/** Endereços ao acaso que servem uma vez. Pedem-se pela ligação autenticada; quem os tem, já provou quem é. */
export class Tickets<T> {
  readonly #open = new Map<string, { readonly what: T; readonly until: number }>();

  give(what: T): string {
    const now = Date.now();
    for (const [ticket, { until }] of this.#open) if (until < now || this.#open.size >= MAX) this.#open.delete(ticket);
    const ticket = randomBytes(24).toString("base64url");
    this.#open.set(ticket, { what, until: now + LIFE_MS });
    return ticket;
  }

  take(ticket: string): T | undefined {
    const found = this.#open.get(ticket);
    this.#open.delete(ticket);
    return found && found.until >= Date.now() ? found.what : undefined;
  }
}
