import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { TextFile } from "@astro/memory/own";
import type { Hub } from "./hub.ts";

const TIMEOUT_MS = 60_000;

interface State {
  readonly on: boolean;
  /** O que o PC confirmou ter, e em que PC foi. Sem isto, não há cópia nenhuma por apagar. */
  readonly sent?: string | undefined;
  readonly at?: string | undefined;
}

/** O que a página mostra. */
export interface CopyView {
  readonly computer: boolean;
  readonly online: boolean;
  readonly on: boolean;
  /** Quando foi a última cópia que o PC confirmou. Desligada, diz que ainda lá está por apagar. */
  readonly at: string | null;
  readonly problem: string | null;
}

/** A cópia da memória no PC, para ler. Só vai num sentido, e só se a pessoa a ligar. Desligá-la apaga-a de lá. */
export class Copy {
  readonly #file: string;
  readonly #hub: Pick<Hub, "name" | "since" | "online" | "call">;
  readonly #files: () => Promise<readonly TextFile[]>;
  #state: State = { on: false };
  #problem: string | undefined;
  #going: Promise<void> | undefined;

  constructor(file: string, hub: Pick<Hub, "name" | "since" | "online" | "call">, files: () => Promise<readonly TextFile[]>) {
    this.#file = file;
    this.#hub = hub;
    this.#files = files;
    try {
      this.#state = JSON.parse(readFileSync(file, "utf8")) as State;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  get view(): CopyView {
    return { computer: this.#hub.name !== undefined, online: this.#hub.online, on: this.#state.on, at: this.#state.at ?? null, problem: this.#problem ?? null };
  }

  async set(on: boolean, signal?: AbortSignal): Promise<void> {
    this.#save({ ...this.#state, on });
    await this.#going;
    await this.send(signal);
  }

  /** Leva ao PC o que mudou. Com ele desligado, fica para quando voltar. */
  send(signal?: AbortSignal): Promise<void> { return this.#going ??= this.#send(signal).finally(() => { this.#going = undefined; }); }

  async #send(signal: AbortSignal | undefined): Promise<void> {
    const { on, sent } = this.#state;
    if (!this.#hub.online || !on && sent === undefined) return;
    try {
      const files = on ? await this.#files() : [];
      const mark = createHash("sha256").update(JSON.stringify([this.#hub.since, files])).digest("hex");
      if (mark !== sent) {
        const { kept = 0 } = await this.#hub.call("mirror", { files }, TIMEOUT_MS, signal) as { kept?: number };
        this.#save({ on: this.#state.on, ...(on && { sent: mark, at: new Date().toISOString() }) });
        this.#problem = kept ? `Deixei ${kept} arquivo${kept === 1 ? "" : "s"} por atualizar: você mudou ou criou outro com o mesmo nome.` : undefined;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#problem = /não conhece essa ação/.test(message) ? "O agente do PC é antigo e ainda não sabe fazer a cópia. É preciso atualizá-lo." : message;
    }
  }

  #save(state: State): void {
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.#file}.novo`, JSON.stringify(state), { mode: 0o600 });
    renameSync(`${this.#file}.novo`, this.#file);
    this.#state = state;
  }
}
