import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Device { readonly id: string; readonly name: string; readonly at: number; readonly seen: number | null }
interface Kept extends Device { readonly hash: string }

const MOST = 10;
/** De quanto em quanto tempo se escreve no disco que o aparelho passou por cá. */
const SEEN_MS = 60_000;
const hashOf = (password: string) => createHash("sha256").update(password).digest("hex");

/** Uma senha por aparelho, feita aqui e mostrada uma só vez. No disco só fica o resumo dela. */
export class Keys {
  readonly #file: string;
  #all: Kept[];
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.#file = join(dir, "aparelhos.json");
    try { this.#all = JSON.parse(readFileSync(this.#file, "utf8")) as Kept[]; } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      this.#all = [];
    }
  }
  get devices(): Device[] { return this.#all.map(({ hash: _, ...device }) => device); }

  /** Nada, se já há aparelhos demais. */
  add(name: string, now = Date.now()): { readonly id: string; readonly password: string } | undefined {
    if (this.#all.length >= MOST) return undefined;
    const [id, password] = [randomBytes(6).toString("hex"), randomBytes(32).toString("base64url")];
    this.#save([...this.#all, { id, name, at: now, seen: null, hash: hashOf(password) }]);
    return { id, password };
  }
  remove(id: string): void { this.#save(this.#all.filter((one) => one.id !== id)); }
  has(id: string): boolean { return this.#all.some((one) => one.id === id); }
  clear(): void { this.#save([]); }

  /** O aparelho de um cabeçalho Basic, se a senha for a dele. */
  check(header: string | undefined, now = Date.now()): string | undefined {
    const [, encoded] = /^Basic ([A-Za-z0-9+/=]{1,400})$/i.exec(header ?? "") ?? [];
    if (encoded === undefined) return undefined;
    const given = Buffer.from(encoded, "base64").toString("utf8");
    const at = given.indexOf(":");
    const one = this.#all.find(({ id }) => id === given.slice(0, at));
    if (!one || !timingSafeEqual(Buffer.from(hashOf(given.slice(at + 1))), Buffer.from(one.hash))) return undefined;
    if (now - (one.seen ?? 0) > SEEN_MS) this.#save(this.#all.map((other) => (other === one ? { ...one, seen: now } : other)));
    return one.id;
  }

  #save(all: Kept[]): void {
    writeFileSync(`${this.#file}.novo`, JSON.stringify(all), { mode: 0o600 });
    renameSync(`${this.#file}.novo`, this.#file);
    this.#all = all;
  }
}
