import { chromium, devices, webkit, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { NAME } from "./serve.ts";

export interface Screen {
  readonly name: string;
  readonly narrow: boolean;
  readonly options: BrowserContextOptions;
  launch(): Promise<Browser>;
}

const LANGUAGE = { locale: "pt-BR", timezoneId: "Europe/Lisbon" };
const phone = devices["iPhone 15"]!;

/** `ASTRO_CHROMIUM` indica um Chrome já instalado. */
const executablePath = process.env["ASTRO_CHROMIUM"];
const openChromium = (...more: string[]) => chromium.launch({
  ...(executablePath ? { executablePath } : { channel: "chrome" }),
  // Sem placa gráfica, o Chrome só desenha o eclipse se se pedir.
  args: ["--no-proxy-server", "--enable-unsafe-swiftshader", `--host-resolver-rules=MAP ${NAME} 127.0.0.1`, ...more],
});

export const PC: Screen = {
  name: "PC, Chrome", narrow: false, launch: openChromium,
  options: { ...LANGUAGE, viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true },
};

/** O motor do Safari só corre com `ASTRO_WEBKIT=1`. Sem ele, só se confirma o ecrã. */
export const IPHONE: Screen = process.env["ASTRO_WEBKIT"] === "1"
  ? { name: "iPhone, WebKit", narrow: true, launch: () => webkit.launch(), options: { ...phone, ...LANGUAGE, ignoreHTTPSErrors: true } }
  : { name: "ecrã de iPhone, Chrome", narrow: true, launch: () => openChromium(), options: { ...phone, ...LANGUAGE, ignoreHTTPSErrors: true } };

/** O PC com um ficheiro de som no lugar do microfone. */
export const hearing = (file: string): Screen => ({
  ...PC, name: "PC, Chrome com microfone",
  launch: () => openChromium("--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${file}%noloop`),
});

/** A página abre só com o ASTRO. Isto abre o que está escrito. */
export async function openTalk(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Conversas", exact: true }).click();
  await page.getByLabel("Mensagem", { exact: true }).waitFor();
}

/** Volta a deixar só o ASTRO. */
export const closeTalk = (page: Page): Promise<void> => page.getByRole("button", { name: "Fechar conversas" }).click();
