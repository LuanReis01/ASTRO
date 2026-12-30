import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Alert } from "@astro/openclaw-agenda/bridge";

/** Uma versão que a VM já descarregou, construída e testada a partir do main (infra/host/atualizar.sh). */
export interface Ready {
  readonly version: string;
  readonly title: string;
  readonly news: readonly string[];
}
/** `delayed`: não se tentou. `failed`: voltou à anterior. `broken`: nem isso conseguiu. */
export type Result = "installed" | "delayed" | "failed" | "broken";
export interface Installed { readonly version: string; readonly result: Result; readonly at: number }

const RESULTS: Readonly<Record<string, Result>> = { instalada: "installed", adiada: "delayed", falhou: "failed", avariada: "broken" };
/** Enquanto a oferta é de hoje, um "sim" chega para a aceitar. */
const FRESH_MS = 24 * 3_600_000;
const clean = (value: unknown, longest: number) => String(value ?? "").replace(/[\p{C}\s]+/gu, " ").trim().slice(0, longest);

/** O que o dono autoriza: o nome e a versão exata, para a autorização não servir para outra. */
export const nameOf = ({ title, version }: Ready) => `${title} (${version})`;

/**
 * As mensagens entre o Gateway e o root, numa pasta do root. O Gateway só pode deixar lá o pedido, e o root só instala
 * a versão que ele próprio descarregou e confirmou.
 */
export class Updates {
  readonly #folder: string | undefined;
  constructor(folder: string | undefined) { this.#folder = folder; }

  async #read(name: string): Promise<string | undefined> {
    if (this.#folder === undefined) return undefined;
    try { return await readFile(join(this.#folder, name), "utf8"); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async ready(): Promise<Ready | undefined> {
    const text = await this.#read("pronta.json");
    if (text === undefined) return undefined;
    const { versao, titulo, novidades } = JSON.parse(text) as Record<string, unknown>;
    if (typeof versao !== "string" || !/^[0-9a-f]{12}$/.test(versao)) return undefined;
    const news = (Array.isArray(novidades) ? novidades : []).map((one) => clean(one, 300)).filter(Boolean).slice(0, 10);
    return { version: versao, title: clean(titulo, 80) || "Atualização do ASTRO", news };
  }

  async untoldReady(): Promise<Ready | undefined> {
    const ready = await this.ready();
    return ready && (await this.#read("avisada"))?.trim() !== ready.version ? ready : undefined;
  }
  async toldReady({ version }: Ready): Promise<void> { await writeFile(join(this.#folder!, "avisada"), version, { mode: 0o600 }); }

  /** Acabou de lhe ser oferecida: a resposta seguinte pode ser só "sim". */
  async fresh(now = Date.now()): Promise<boolean> {
    try { return this.#folder !== undefined && now - (await stat(join(this.#folder, "avisada"))).mtimeMs < FRESH_MS; } catch { return false; }
  }

  async untoldResult(): Promise<Installed | undefined> {
    const text = await this.#read("resultado.json");
    if (text === undefined) return undefined;
    const { versao, resultado, quando } = JSON.parse(text) as Record<string, unknown>;
    const result = RESULTS[String(resultado)];
    if (!result || (await this.#read("contada"))?.trim() === `${versao} ${quando}`) return undefined;
    return { version: String(versao), result, at: Number(quando) };
  }
  async toldResult({ version, at }: Installed): Promise<void> { await writeFile(join(this.#folder!, "contada"), `${version} ${at}`, { mode: 0o600 }); }

  /** Só depois da autorização do dono. */
  async install({ version }: Ready): Promise<void> { await writeFile(join(this.#folder!, "pedido"), version, { mode: 0o600 }); }
}

export const offerOf = ({ title, news }: Ready) => ["🛠️ **Atualização pronta: " + title + "**", ...news.map((one) => `- ${one}`),
  "Já foi revista e testada. Faço antes uma cópia de segurança e, se algo correr mal, volto sozinho à versão atual. Fico alguns minutos sem responder. Quer que eu instale agora?"].join("\n\n");

export const offerAlert = ({ title }: Ready, sessionKey: string): Alert => ({
  title: "Atualização pronta", text: title, spoken: `Senhor, tenho uma atualização pronta: ${title}. Fico alguns minutos sem responder. Quer que eu instale agora?`, sessionKey,
});

export const resultOf = ({ result }: Installed) => ({
  installed: "✅ **Atualização instalada.** Estou de volta, senhor, e tudo respondeu como devia. Se a página estiver aberta, recarregue-a.",
  delayed: "⚠️ **Não instalei a atualização.** O travão estava puxado ou faltou espaço para guardar o estado atual. Nada mudou. Diga “instala a atualização” para tentar outra vez.",
  failed: "⚠️ **A atualização não ficou boa, e voltei à versão anterior.** Os seus dados estão como antes. Não volto a oferecer essa versão.",
  broken: "⚠️ **A atualização falhou e não voltei à versão anterior por completo.** Os dados de antes estão guardados na VM. Peça ajuda no projeto.",
})[result];

export const offerHint = (ready: Ready) => `Há uma atualização do ASTRO pronta, e você já perguntou se ele a quer instalar. Se ele disser que sim, ou pedir para atualizar, `
  + `chame astro_improvements com action install e title ${JSON.stringify(nameOf(ready))}. A autorização aparece na tela dele. Se falar de outra coisa, não insista.`;
