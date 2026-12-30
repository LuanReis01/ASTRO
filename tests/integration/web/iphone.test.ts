import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { closeTalk, IPHONE, openTalk, PC } from "./browser.ts";
import { startFakeVoice } from "./fake-voice.ts";
import { startLine } from "./line.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const QUESTION = readFileSync(join(import.meta.dirname, "som/astro-que-horas-sao.wav")).toString("base64");

/** O que o iPhone faz à página e um navegador de computador não faz. Corre dentro da página. */
function pretend(): void {
  const phone = { hidden: false, opened: 0, tracks: [] as MediaStreamTrack[], play: async (_audio: string) => {} };
  (window as any).iphone = phone;
  Object.defineProperty(document, "visibilityState", { get: () => (phone.hidden ? "hidden" : "visible") });
  let context: AudioContext;
  let out: MediaStreamAudioDestinationNode;
  phone.play = async (audio) => {
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)).buffer);
    source.connect(out);
    source.start();
  };
  const getUserMedia = async () => {
    // Com a página escondida, o iPhone recusa o microfone.
    if (phone.hidden) throw new DOMException("escondida", "NotAllowedError");
    context = new AudioContext();
    out = context.createMediaStreamDestination();
    phone.opened++;
    phone.tracks.push(out.stream.getAudioTracks()[0]!);
    return out.stream;
  };
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia } });
}

describe("a página no iPhone", { timeout: 240_000 }, () => {
  const browsers: Browser[] = [];
  const errors: string[] = [];
  let gw: Gateway;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let line: Awaited<ReturnType<typeof startLine>>;
  let context: BrowserContext;
  let phone: Page;
  let pc: Page;

  const pair = async (page: Page) => {
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await page.getByRole("button", { name: "Ligar a escuta" }).waitFor();
  };
  const enter = async (page: Page, query = "") => {
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${line.port}/astro/${query}`);
  };
  const setHidden = (page: Page, hidden: boolean) => page.evaluate((value) => {
    (window as any).iphone.hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  const mode = (page: Page, name: string, timeout = 15_000) => page.locator(`.ear.${name}`).waitFor({ timeout });
  const write = async (page: Page, text: string) => {
    await page.getByLabel("Mensagem", { exact: true }).fill(text);
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
  };
  const reply = (page: Page, text: string) => page.locator(".reply:not(.live)", { hasText: text });
  const opened = (page: Page) => page.evaluate(() => (window as any).iphone.opened as number);
  const shot = async (page: Page, name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
  };
  const until = async (what: string, ready: () => boolean, seconds = 20) => {
    for (let i = 0; i < seconds * 10; i++) {
      if (ready()) return;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.fail(`${what}: não aconteceu em ${seconds} s. Gravações: ${voice.heard.length}. Falas: ${voice.spoken.join(" | ")}`);
  };

  before(async () => {
    [model, voice] = await Promise.all([startFakeModel(), startFakeVoice()]);
    gw = await startGateway({ plugin: true, voiceSocket: voice.socket, memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl } });
    line = await startLine(gw.port);
    const [small, big] = await Promise.all([IPHONE.launch(), PC.launch()]);
    browsers.push(small, big);
    context = await small.newContext(IPHONE.options);
    context.setDefaultTimeout(10_000);
    await context.addInitScript(pretend);
    phone = await context.newPage();
    await enter(phone);
    await pair(phone);
    pc = await (await big.newContext(PC.options)).newPage();
    await pc.goto(`http://127.0.0.1:${gw.port}/astro/`);
    await pair(pc);
    await openTalk(pc);
    await openTalk(phone);
    await write(phone, answer("Olá do iPhone", { text: "Olá para si." }));
    await reply(phone, "Olá para si.").waitFor();
    await pc.getByRole("navigation").getByRole("listitem").getByRole("button").first().click();
    await reply(pc, "Olá para si.").waitFor();
  });
  after(async () => {
    await Promise.all(browsers.map((b) => b.close()));
    await line?.stop();
    await gw?.stop();
    await voice?.stop();
    await model?.stop();
  });

  test("ao desbloquear noutra rede, mostra depressa o que se passou entretanto", async () => {
    await setHidden(phone, true);
    line.freeze();
    await write(pc, answer("Escrito no PC", { text: "Isto passou-se com o ecrã apagado." }));
    await reply(pc, "com o ecrã apagado").waitFor();
    await setHidden(phone, false);
    await reply(phone, "com o ecrã apagado").waitFor({ timeout: 9_000 });
  });

  test("uma mensagem enviada quando a rede muda chega sozinha, e uma só vez", async () => {
    line.freeze();
    await write(phone, answer("Enviada a mudar para 4G", { text: "Recebi em 4G." }));
    await reply(phone, "Recebi em 4G.").waitFor({ timeout: 15_000 });
    assert.equal(await phone.locator(".said", { hasText: "Enviada a mudar" }).count(), 1);
    assert.equal(await phone.getByText("Não foi possível enviar.").count(), 0);
  });

  test("o que se estava a escrever sobrevive a o iPhone descarregar a página", async () => {
    await phone.getByLabel("Mensagem", { exact: true }).fill("Ainda a meio");
    await phone.reload();
    assert.equal(await phone.getByLabel("Mensagem", { exact: true }).inputValue(), "Ainda a meio");
    await phone.getByLabel("Mensagem", { exact: true }).fill("");
    await closeTalk(phone);
  });

  test("com o microfone cortado com o ecrã apagado, volta a ouvir ao desbloquear", async () => {
    await phone.getByRole("button", { name: "Ligar a escuta" }).click();
    await mode(phone, "waiting");
    const before = await opened(phone);
    await setHidden(phone, true);
    await phone.evaluate(() => {
      const track = (window as any).iphone.tracks.at(-1) as MediaStreamTrack;
      track.stop();
      track.dispatchEvent(new Event("ended"));
    });
    await phone.waitForTimeout(500);
    assert.equal(await phone.locator(".problem").count(), 0);
    await setHidden(phone, false);
    await mode(phone, "waiting");
    assert.equal(await opened(phone), before + 1);
  });

  test("com o microfone calado pelo sistema, abre-o outra vez", async () => {
    const before = await opened(phone);
    await setHidden(phone, true);
    await phone.evaluate(() => Object.defineProperty((window as any).iphone.tracks.at(-1), "muted", { value: true }));
    await setHidden(phone, false);
    await phone.waitForFunction((n) => (window as any).iphone.opened > n, before, { timeout: 8_000 });
    await mode(phone, "waiting");
    // Um microfone bom não se reabre: podia voltar a pedir autorização.
    const now = await opened(phone);
    await setHidden(phone, true);
    await setHidden(phone, false);
    await phone.waitForTimeout(4_000);
    assert.equal(await opened(phone), now);
    await mode(phone, "waiting");
  });

  test("um separador esquecido não impede o outro de ouvir, e volta a ouvir quando se regressa a ele", async () => {
    await setHidden(phone, true);
    const other = await context.newPage();
    await enter(other, "?ouvir");
    await other.locator(".ear.hearing, .ear.waiting, .ear.blocked").waitFor({ timeout: 10_000 });
    await setHidden(phone, false);
    await mode(phone, "elsewhere");
    await setHidden(phone, true);
    await setHidden(other, true);
    await setHidden(phone, false);
    await mode(phone, "waiting");
    await other.close();
  });

  test("uma resposta falada que a rede cortou a meio continua ao voltar", async () => {
    // Conforme a certeza do detetor, ouve-se uma ou duas vezes.
    voice.expect("Astro, conta uma história.", "Astro, conta uma história.");
    const story = "Era uma vez um eclipse muito calado que vivia num telemóvel. Um dia a rede foi abaixo e ninguém deu por isso. No fim, a história acabou bem.";
    answer("Conta uma história.", { text: story, pauseMs: 250 });
    await phone.waitForTimeout(3_000);
    await phone.evaluate((audio) => (window as any).iphone.play(audio), QUESTION);
    await until("começar a história", () => voice.spoken.some((text) => text.startsWith("Era uma vez")));
    line.freeze();
    await setHidden(phone, true);
    await reply(pc, "acabou bem").waitFor();
    await setHidden(phone, false);
    await until("dizer o fim", () => voice.spoken.some((text) => text.includes("acabou bem")));
    // Se não chegou som nenhum da primeira frase, pede-a outra vez, mas só uma.
    assert.ok(voice.spoken.filter((text) => text.startsWith("Era uma vez")).length <= 2);
    await mode(phone, "open");
  });

  test("um toque chega para o deixar ouvir", async () => {
    await phone.reload();
    await phone.locator(".ear.waiting, .ear.blocked").waitFor();
    // O fim do toque é que autoriza o som, e não o princípio.
    const heard = await phone.evaluate(() => {
      const kinds: string[] = [];
      const resume = AudioContext.prototype.resume;
      Object.defineProperty(AudioContext.prototype, "state", { get: () => "suspended", configurable: true });
      AudioContext.prototype.resume = function () { kinds.push(String(window.event?.type)); return resume.call(this); };
      (window as any).kinds = kinds;
      return kinds.length;
    });
    assert.equal(heard, 0);
    await phone.touchscreen.tap(200, 500);
    const kinds = await phone.evaluate(() => (window as any).kinds as string[]);
    assert.ok(kinds.some((kind) => ["pointerup", "touchend", "click"].includes(kind)), kinds.join());
    await phone.evaluate(() => { delete (AudioContext.prototype as any).state; });
    await phone.reload();
  });

  /** O iPhone põe o teclado por cima da página, sem a encolher. */
  const keyboard = (height: number | undefined) => phone.evaluate((value) => {
    const view = window.visualViewport!;
    if (value === undefined) delete (view as any).height;
    else Object.defineProperty(view, "height", { value, configurable: true });
    view.dispatchEvent(new Event("resize"));
  }, height);

  const showTalk = async () => { if (!await phone.getByLabel("Mensagem", { exact: true }).isVisible()) await openTalk(phone); };

  test("com o teclado aberto, a caixa de escrever fica à vista", async () => {
    await showTalk();
    await phone.getByLabel("Mensagem", { exact: true }).focus();
    const bottom = async () => { const box = (await phone.locator(".composer").boundingBox())!; return box.y + box.height; };
    const whole = await bottom();
    await keyboard(330);
    assert.ok(await bottom() <= 330, `a caixa acaba em ${await bottom()}`);
    assert.ok((await phone.locator(".scroller").boundingBox())!.height > 150);
    await shot(phone, "iphone-teclado");
    await keyboard(undefined);
    assert.equal(await bottom(), whole);
  });

  test("um pedido com PIN aparece só com o ASTRO no ecrã, e o teclado não o tapa", async () => {
    await closeTalk(phone);
    await write(pc, script("Esqueça o carro", { tool: "astro_memory_forget", args: { id: "00000000-0000-0000-0000-000000000000", content: "O carro é um Clio" } }));
    const card = phone.getByRole("alertdialog");
    for (const [label, tap] of [["PIN novo", false], ["Repita o PIN", true]] as const) {
      const field = card.getByLabel(label);
      await field.focus();
      await keyboard(330);
      const box = (await field.boundingBox())!;
      assert.ok(box.y >= 0 && box.y + box.height <= 330, `${label} está entre ${box.y} e ${box.y + box.height}`);
      assert.equal(await phone.getByRole("button", { name: "Conversas", exact: true }).isVisible(), false, "o botão ficava por cima do pedido");
      if (!tap) await shot(phone, "iphone-pin-teclado");
      await field.fill("482913");
    }
    await keyboard(undefined);
    await card.getByRole("button", { name: "Autorizar uma vez" }).click();
    await card.waitFor({ state: "detached" });
    await openTalk(phone);
  });

  test("tocar num aviso abre a conversa escrita", async () => {
    const key = await phone.evaluate(() => decodeURIComponent(location.hash.slice(2)));
    await closeTalk(phone);
    await phone.evaluate((sessionKey) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { kind: "open", sessionKey } })), key);
    await reply(phone, "Olá para si.").waitFor();
    const fresh = await context.newPage();
    await enter(fresh, `?ler#/${encodeURIComponent(key)}`);
    await reply(fresh, "Olá para si.").waitFor();
    assert.equal(await fresh.evaluate(() => location.search), "");
    await fresh.close();
  });

  test("nada fica por baixo do relógio, da ilha nem da barra de baixo", async () => {
    await showTalk();
    // O navegador leva um instante a aplicar as margens novas.
    const settles = async (what: string, right: () => Promise<boolean>) => {
      for (let i = 0; i < 20; i++) {
        if (await right()) return;
        await phone.waitForTimeout(100);
      }
      assert.fail(`${what} ficou fora do sítio`);
    };
    const session = await context.newCDPSession(phone);
    const insets = (values: object) => session.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: values } as never);
    await insets({ top: 59, bottom: 34, left: 0, right: 0 });
    await phone.getByRole("button", { name: "Lista de conversas" }).click();
    await phone.getByRole("button", { name: /^Segurança/ }).click();
    const heading = phone.getByRole("heading", { name: "Segurança" });
    await settles("o título", async () => (await heading.boundingBox())!.y >= 59);
    await shot(phone, "iphone-seguranca");
    await phone.getByRole("button", { name: "Voltar à conversa" }).click();
    await phone.setViewportSize({ width: 852, height: 393 });
    await insets({ top: 0, bottom: 21, left: 59, right: 59 });
    for (const inside of [phone.getByRole("button", { name: "Lista de conversas" }), phone.locator(".composer")]) {
      await settles("a margem esquerda", async () => (await inside.boundingBox())!.x >= 59);
    }
    await settles("a margem direita", async () => { const stage = (await phone.locator(".stage").boundingBox())!; return stage.x + stage.width <= 852 - 59; });
    await shot(phone, "iphone-deitado");
  });

  test("lê a localização só quando o pedido precisa, e nunca no computador", async () => {
    const watch = (page: Page) => page.evaluate(() => {
      const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      (window as any).looked = 0;
      navigator.geolocation.getCurrentPosition = (...args) => { (window as any).looked++; real(...args); };
    });
    const looked = (page: Page) => page.evaluate(() => (window as any).looked as number);
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 38.571, longitude: -7.9135 });
    await Promise.all([watch(phone), watch(pc)]);
    const ask = async (page: Page, said: string, text: string) => {
      await write(page, answer(said, { text }));
      await reply(page, text).waitFor();
    };
    await ask(phone, "Me conta uma história", "Era uma vez.");
    assert.equal(await looked(phone), 0);
    await ask(phone, "Há uma farmácia aqui perto?", "Há uma na praça.");
    assert.equal(await looked(phone), 1);
    assert.match(model.lastRequest(), /A pessoa está agora em Évora, Portugal/);
    assert.doesNotMatch(model.lastRequest(), /38\.57|7\.91/);
    await ask(pc, "E um banco aqui perto?", "Há um na avenida.");
    assert.equal(await looked(pc), 0);
    assert.match(model.lastRequest(), /A pessoa está no computador, em casa/);
    // Se a pessoa não deixa, o pedido segue na mesma, e o ASTRO diz como se liga.
    await context.clearPermissions();
    await phone.evaluate(() => {
      navigator.geolocation.getCurrentPosition = (_ok, no) => no!({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    });
    await ask(phone, "E um café aqui perto?", "Preciso da localização.");
    assert.match(model.lastRequest(), /não deixou ler a localização/);
  });

  test("a página não teve erros", () => assert.deepEqual(errors, []));
});
