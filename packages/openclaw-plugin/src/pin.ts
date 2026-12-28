import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { readJson, writeJson } from "./file.ts";

interface Saved {
  readonly salt: string;
  readonly hash: string;
  /** Tentativas erradas desde a última certa. */
  readonly failures: number;
  readonly lockedUntil: number;
}

export type PinResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "missing" | "weak" }
  | { readonly ok: false; readonly reason: "wrong"; readonly left: number }
  | { readonly ok: false; readonly reason: "locked"; readonly minutes: number };

const TRIES = 5;
const LOCK_MS = 15 * 60_000;
const derive = promisify(scrypt) as (pin: string, salt: Buffer, length: number) => Promise<Buffer>;

/** Seis algarismos, e nenhum dos que se experimentam primeiro. */
export const isStrong = (pin: unknown): pin is string => {
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return false;
  const steps = new Set([...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i])));
  return !(steps.size === 1 && [-1, 0, 1].includes([...steps][0]!)) && !/^(\d\d)\1\1$|^(\d{3})\2$/.test(pin);
};

/**
 * O segundo fator do nível 3: um PIN que só o dono sabe, verificado aqui e nunca na página.
 * Depois de 5 enganos, só aceita uma tentativa a cada 15 minutos.
 */
export class Pin {
  readonly #path: string;
  readonly #now: () => number;
  /** Uma tentativa de cada vez, para várias ao mesmo tempo contarem todas. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(path: string, now: () => number = Date.now) {
    this.#path = path;
    this.#now = now;
  }

  exists(): boolean { return readJson<Saved>(this.#path) !== undefined; }

  check(pin: unknown): Promise<PinResult> { return this.#alone(() => this.#check(pin)); }

  /** Cria o PIN ou, com o atual, muda-o. */
  set(pin: unknown, current: unknown): Promise<PinResult> {
    return this.#alone(async () => {
      if (this.exists()) {
        const known = await this.#check(current);
        if (!known.ok) return known;
      }
      if (!isStrong(pin)) return { ok: false, reason: "weak" };
      const salt = randomBytes(16);
      this.#save({ salt: salt.toString("hex"), hash: (await derive(pin, salt, 32)).toString("hex"), failures: 0, lockedUntil: 0 });
      return { ok: true };
    });
  }

  async #check(pin: unknown): Promise<PinResult> {
    const saved = readJson<Saved>(this.#path);
    if (!saved) return { ok: false, reason: "missing" };
    const wait = saved.lockedUntil - this.#now();
    if (wait > 0) return { ok: false, reason: "locked", minutes: Math.ceil(wait / 60_000) };
    // Conta-se antes de verificar: desligar a meio não dá tentativas grátis.
    const failures = saved.failures + 1;
    const locked = failures >= TRIES;
    this.#save({ ...saved, failures, lockedUntil: locked ? this.#now() + LOCK_MS : 0 });
    const right = typeof pin === "string" && timingSafeEqual(await derive(pin, Buffer.from(saved.salt, "hex"), 32), Buffer.from(saved.hash, "hex"));
    if (right) {
      this.#save({ ...saved, failures: 0, lockedUntil: 0 });
      return { ok: true };
    }
    return locked ? { ok: false, reason: "locked", minutes: LOCK_MS / 60_000 } : { ok: false, reason: "wrong", left: TRIES - failures };
  }

  #save(saved: Saved): void { writeJson(this.#path, saved); }

  #alone<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work);
    this.#queue = result.catch(() => undefined);
    return result;
  }
}
