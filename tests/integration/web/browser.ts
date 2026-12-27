import { chromium, devices, webkit, type Browser, type BrowserContextOptions } from "playwright-core";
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
const openChromium = () => chromium.launch({
  ...(executablePath ? { executablePath } : { channel: "chrome" }),
  args: ["--no-proxy-server", `--host-resolver-rules=MAP ${NAME} 127.0.0.1`],
});

export const PC: Screen = {
  name: "PC, Chrome", narrow: false, launch: openChromium,
  options: { ...LANGUAGE, viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true },
};

/** O motor do Safari só corre com `ASTRO_WEBKIT=1`. Sem ele, só se confirma o ecrã. */
export const IPHONE: Screen = process.env["ASTRO_WEBKIT"] === "1"
  ? { name: "iPhone, WebKit", narrow: true, launch: () => webkit.launch(), options: { ...phone, ...LANGUAGE } }
  : { name: "ecrã de iPhone, Chrome", narrow: true, launch: openChromium, options: { ...phone, ...LANGUAGE } };
