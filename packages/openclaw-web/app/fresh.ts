/** Depois de uma atualização, a página aberta ainda é a antiga. Recarrega-se sozinha, quando ninguém a está a usar. */
const FILES = ["./", "app.js", "app.css", "ear.js", "microphone.js"];
const LOOK_MS = 2_000;
/** O Gateway aceita ligações uns segundos antes de entregar a página. */
const TRIES = 12;

/** O que o servidor tem agora. Sem resposta, não se sabe. */
async function published(): Promise<string | undefined> {
  try {
    const tags = await Promise.all(FILES.map(async (file) => (await fetch(file, { method: "HEAD", cache: "no-store" })).headers.get("etag")));
    return tags.includes(null) ? undefined : tags.join();
  } catch { return undefined; }
}

export class Fresh {
  readonly #idle: () => boolean;
  readonly #loaded = published();
  #waiting = false;
  constructor(idle: () => boolean) { this.#idle = idle; }

  /** Chama-se sempre que a ligação volta: é quando o ASTRO pode ter mudado. */
  async check(tries = TRIES): Promise<void> {
    const [loaded, now] = await Promise.all([this.#loaded, published()]);
    if (now === undefined && tries > 1) return void setTimeout(() => void this.check(tries - 1), LOOK_MS);
    if (loaded === undefined || now === undefined || loaded === now || this.#waiting) return;
    this.#waiting = true;
    const timer = setInterval(() => {
      if (!this.#idle()) return;
      clearInterval(timer);
      location.reload();
    }, LOOK_MS);
  }
}

/** Não há nada escrito por enviar. */
export const nothingTyped = (): boolean =>
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].every((field) => field.type === "file" || field.type === "checkbox" || field.type === "radio" || !field.value);
