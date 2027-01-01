import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { answer, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { hearing, IPHONE, openTalk, closeTalk } from "./browser.ts";
import { RATE, readWav, startFakeVoice, wav } from "./fake-voice.ts";
import { startServe } from "./serve.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const sound = (name: string) => readWav(readFileSync(join(import.meta.dirname, "som", `${name}.wav`)));
const QUESTION = sound("astro-que-horas-sao");
const OVER = sound("e-amanha-vai-chover");

/** Um ficheiro de som com cada fala no seu segundo e um ruído de fundo muito baixo no resto. */
function scene(seconds: number, ...lines: ReadonlyArray<readonly [at: number, line: Float32Array]>): Buffer {
  const out = Float32Array.from({ length: seconds * RATE }, () => (Math.random() - 0.5) * 0.002);
  for (const [at, line] of lines) line.forEach((s, i) => { out[Math.round(at * RATE) + i]! += s; });
  return wav(out);
}

describe("conversa falada na página, com a palavra ASTRO", { timeout: 600_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-som-"));
  const browsers: Browser[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  const island: Array<{ mode: string; text: string }> = [];
  let gw: Gateway;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let page: Page;

  before(async () => {
    [model, voice, serve] = await Promise.all([startFakeModel(), startFakeVoice(), startServe()]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, voiceSocket: voice.socket,
      memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
    });
    serve.to(gw.port);
    answer("Que horas é a reunião?", { text: "Já são quase três da tarde. Ainda dá tempo de um café antes da reunião.", pauseMs: 30 });
    answer("E amanhã, será que vai chover?", { text: "Amanhã não chove." });
  });
  after(async () => {
    await Promise.all(browsers.map((b) => b.close()));
    await serve?.stop();
    await gw?.stop();
    await voice?.stop();
    await model?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  async function pair(target: Page): Promise<void> {
    await target.getByRole("button", { name: "Pedir código" }).click();
    const code = (await target.locator(".command").innerText()).split(" ").at(-1)!;
    await gw.cli("pair", code, "--yes");
    await target.getByRole("button", { name: "Ligar a escuta" }).waitFor();
  }
  const listen = (target: Page) => target.getByRole("button", { name: "Ligar a escuta" }).click();
  const startAnew = async (target: Page) => {
    await openTalk(target);
    await target.getByRole("button", { name: "Nova conversa" }).last().click();
    await closeTalk(target);
  };
  const mode = async (target: Page, name: string, timeout = 30_000) => {
    try {
      await target.locator(`.ear.${name}`).waitFor({ timeout });
    } catch {
      const now = await target.locator("body").innerText().catch(() => "sem página");
      assert.fail(`não chegou a "${name}". No ecrã: ${now}. Falas: ${voice.spoken.join(" | ")}. Gravações: ${voice.heard.map((h) => h.length / RATE).join(", ")}. Consola: ${logs.join(" | ")}`);
    }
  };
  const shot = async (target: Page, name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await target.screenshot({ path: join(SHOTS, `${name}.png`) });
  };
  /** Espera sem ficar preso para sempre. */
  const until = async (what: string, ready: () => boolean, seconds = 30) => {
    for (let i = 0; i < seconds * 10; i++) {
      if (ready()) return;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.fail(`${what}: não aconteceu em ${seconds} s. Falas: ${voice.spoken.join(" | ")}. Gravações: ${voice.heard.length}`);
  };
  const watchErrors = (target: Page, origin: string) => {
    target.on("console", (message) => logs.push(message.text()));
    target.on("pageerror", (e) => errors.push(String(e)));
    target.on("request", (r) => { if (new URL(r.url()).origin !== origin && !r.url().startsWith("blob:")) errors.push(r.url()); });
  };

  test("ouve a palavra, envia o pedido e diz a resposta, sem botões", async () => {
    const file = join(dir, "pc.wav");
    // A mesma fala volta mais duas vezes: primeiro para acabar a conversa, e depois sem a palavra.
    writeFileSync(file, scene(90, [10, QUESTION], [24, OVER], [50, QUESTION], [66, QUESTION]));
    voice.expect("Astro, que horas é a reunião?", "E amanhã, será que vai chover?", "Já chega.", "Nosso outro carro.");
    voice.speakFor(1);

    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const context = await browser.newContext(screen.options);
    page = await context.newPage();
    // Como no PC, com a janela do ASTRO tapada por outra.
    await page.addInitScript(() => { document.hasFocus = () => false; });
    page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => {
      if (String(payload).includes("astro.island.put")) island.push((JSON.parse(String(payload)) as { params: { mode: string; text: string } }).params);
    }));
    watchErrors(page, serve.origin);
    await page.goto(`${serve.origin}/astro/`);
    await pair(page);
    await listen(page);
    await mode(page, "waiting", 10_000);
    assert.equal(await page.locator(".orb canvas").count(), 1, "o eclipse é desenhado, e não substituído pela imagem parada");
    const { width, height } = (await page.locator(".orb").boundingBox())!;
    assert.ok(width === height && height > 600, `o eclipse enche o ecrã também à espera: ${width} x ${height}`);
    await shot(page, "pc-voz-espera");
    await until("pedir os avisos", () => voice.spoken.length >= 2);
    voice.speakFor(2);

    await mode(page, "hearing");
    await shot(page, "pc-voz-ouvir");
    await page.locator(".said", { hasText: "Que horas é a reunião?" }).waitFor({ state: "attached" });
    assert.equal(await page.locator(".said").innerText(), "Que horas é a reunião?", "o nome não faz parte do pedido");
    await mode(page, "speaking");
    await shot(page, "pc-voz-falar");
    await until("dizer a resposta", () => voice.spoken.includes("Já são quase três da tarde."));
    const seconds = voice.heard[0]!.length / RATE;
    assert.ok(seconds > 1.4 && seconds < 7, `gravou ${seconds} s`);
  });

  test("o topo do ecrã do PC recebe o que ouviu e cada frase que diz, e depois fica vazio", async () => {
    await until("esvaziar a ilha", () => island.at(-1)?.mode === "");
    const seen = island.map(({ mode, text }) => `${mode}: ${text}`);
    const wanted = ["hearing: Ouvindo…", "thinking: “que horas é a reunião?”", "speaking: Já são quase três da tarde.", "speaking: Ainda dá tempo de um café antes da reunião."];
    assert.deepEqual(wanted.map((line) => seen.findIndex((one) => one.toLowerCase() === line.toLowerCase())).filter((at, i, all) => at < 0 || i > 0 && at <= all[i - 1]!), [], seen.join(" | "));
  });

  test("o modelo fica a saber que o pedido foi falado", () => {
    assert.match(model.lastRequest(), /dita em voz alta e transcrita[\s\S]*Que horas é a reunião\?/);
  });

  test("o registo diz quanto demorou até se ouvir a resposta, só em números", async () => {
    const find = () => /resposta falada, em ms desde o fim do pedido: enviado (\d+), primeira frase (\d+), primeiro som (\d+)/.exec(gw.log());
    await until("registar os tempos", () => find() !== null);
    const times = find()!;
    const [sent, text, sound] = times.slice(1).map(Number);
    assert.ok(sent! <= text! && text! < sound!, times[0]);
  });

  test("depois da resposta, a pergunta seguinte não precisa do nome", async () => {
    await mode(page, "open");
    await shot(page, "pc-voz-conversa");
    // Com a conversa à vista, o estado também se lê.
    await openTalk(page);
    await page.evaluate(() => {
      const seen: string[] = ((window as unknown as { states: string[] }).states = []);
      const note = () => { const now = document.querySelector(".ear .state")?.textContent ?? ""; if (seen.at(-1) !== now) seen.push(now); };
      note();
      new MutationObserver(note).observe(document.querySelector(".ear")!, { subtree: true, childList: true, characterData: true });
    });
    await page.locator(".said", { hasText: "E amanhã, será que vai chover?" }).waitFor({ state: "attached" });
    await page.locator(".reply:not(.live)", { hasText: "Amanhã não chove." }).waitFor({ state: "attached" });
    assert.equal(await page.locator(".said").count(), 2);
    assert.match(model.lastRequest(), /A conversa já estava aberta/);
    await page.locator(".ear .state", { hasText: "Falando" }).waitFor();
    await shot(page, "pc-voz-estado");
    await page.locator(".ear .state", { hasText: "Em conversa" }).waitFor();
    const states = await page.evaluate(() => (window as unknown as { states: string[] }).states);
    const order = ["Em conversa", "Ouvindo", "Pensando", "Falando"].map((name) => states.indexOf(name));
    assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]!)), states.join(" | "));
    await closeTalk(page);
    assert.equal(await page.locator(".ear .state").count(), 0, "sozinho no ecrã, basta a luz");
  });

  const alert = (target: Page, spoken: string, id?: string) => target.evaluate((data) => navigator.serviceWorker.dispatchEvent(
    new MessageEvent("message", { data })), { kind: "alert", spoken, id });

  test("o silêncio não acaba a conversa, e uma notícia diz-se na primeira pausa, uma vez só", async () => {
    await mode(page, "open");
    await page.waitForTimeout(11_000);
    assert.equal(await page.locator(".ear.open").count(), 1, "calados há mais de dez segundos, continua aberta");
    const news = "Terminei a pesquisa sobre aspiradores. O X é o melhor.";
    await alert(page, news, "aviso-1");
    await alert(page, news, "aviso-1");
    await until("dizer a notícia", () => voice.spoken.includes(news), 8);
    await mode(page, "open");
    assert.equal(voice.spoken.filter((line) => line === news).length, 1, "chega por dois caminhos e ouve-se uma vez");
  });

  test("“já chega” acaba a conversa, e volta a ser preciso o nome", async () => {
    const asked = model.requestCount();
    await mode(page, "waiting");
    assert.equal(model.requestCount(), asked, "não passa pelo modelo");
    assert.equal(await page.locator(".said").count(), 2);
  });

  test("se a transcrição não tiver a palavra, o que se ouviu é deitado fora", async () => {
    await until("ouvir pela quarta vez", () => voice.heard.length >= 4);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator(".said").count(), 2);
    assert.equal(await page.locator(".ear.hearing").count(), 0);
  });

  test("um lembrete que chega com a página a ouvir é dito em voz alta", async () => {
    await mode(page, "waiting");
    await alert(page, "Lembrete: tirar o bolo do forno.");
    await until("dizer o lembrete", () => voice.spoken.includes("Lembrete: tirar o bolo do forno."));
    await mode(page, "waiting");
  });

  test("ao recarregar volta a ouvir sozinho, e desligar larga o microfone", async () => {
    await page.reload();
    await page.locator(".ear.waiting, .ear.blocked").waitFor({ timeout: 15_000 });
    await openTalk(page);
    await shot(page, "pc-voz-conversa-aberta");
    await page.getByRole("button", { name: "Ouvir a palavra ASTRO" }).click();
    await page.locator(".ear.off").waitFor();
    await page.reload();
    await page.getByLabel("Mensagem", { exact: true }).waitFor();
    assert.equal(await page.locator(".ear.off").count(), 1, "a conversa continua aberta e a escuta desligada");
  });

  test("um ruído ou a voz de alguém não o calam, e o nome cala-o", async () => {
    const file = join(dir, "ruido.wav");
    writeFileSync(file, scene(60, [10, QUESTION], [20, OVER], [28, OVER], [36, QUESTION]));
    voice.expect("Astro, que horas é a reunião?", "Astro.", "Astro, para.");
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const noisy = await (await browser.newContext(screen.options)).newPage();
    watchErrors(noisy, serve.origin);
    await noisy.addInitScript(() => {
      const stop = AudioBufferSourceNode.prototype.stop;
      (window as any).cuts = 0;
      AudioBufferSourceNode.prototype.stop = function (...args) { (window as any).cuts++; stop.apply(this, args); };
    });
    await noisy.goto(`${serve.origin}/astro/`);
    await pair(noisy);
    await startAnew(noisy);
    const [heard, spoken] = [voice.heard.length, voice.spoken.length];
    await listen(noisy);
    await until("pedir os avisos", () => voice.spoken.length >= spoken + 2);
    voice.speakFor(20);
    await until("dizer a resposta", () => voice.spoken.slice(spoken).includes("Já são quase três da tarde."));
    await mode(noisy, "speaking");
    // Se o detetor ficar na dúvida, a transcrição diz que não foi o nome.
    voice.onlyHears("E amanhã, vai chover?");
    // Regista qualquer mudança de estado enquanto há barulho.
    await noisy.evaluate(() => {
      const seen = ((window as any).seen = new Set<string>());
      const look = () => { seen.add(document.querySelector(".ear")?.className ?? ""); };
      look();
      (window as any).looking = setInterval(look, 50);
    });
    await noisy.waitForTimeout(16_000);
    assert.deepEqual(await noisy.evaluate(() => [...(window as any).seen]), ["ear speaking"], "o ruído mudou o que se vê");
    voice.onlyHears();
    const doubts = voice.heard.length - heard - 1;
    assert.equal(await noisy.evaluate(() => (window as any).cuts), 0, "a resposta parou a meio");
    await mode(noisy, "open");
    // Primeiro só o nome, para parar logo, e depois o pedido.
    assert.equal(voice.heard.length, heard + 3 + doubts);
    assert.equal(await noisy.locator(".said").count(), 1);
    await browser.close();
  });

  test("diz em voz alta o que se responde sem o modelo, e numa conversa ouve mesmo o que lhe pareceu o nome", async () => {
    const file = join(dir, "horas.wav");
    writeFileSync(file, scene(45, [10, QUESTION], [19, QUESTION]));
    voice.expect("Astro, que horas são?", "Que horas é a reunião?");
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const talk = await (await browser.newContext(screen.options)).newPage();
    watchErrors(talk, serve.origin);
    await talk.goto(`${serve.origin}/astro/`);
    await pair(talk);
    await startAnew(talk);
    const spoken = voice.spoken.length;
    const after = () => voice.spoken.slice(spoken);
    await listen(talk);
    await until("dizer as horas", () => after().some((line) => /^(?:São|É) \d+h\d*\.$/.test(line)));
    await mode(talk, "open");
    await until("responder à segunda pergunta", () => after().includes("Já são quase três da tarde."));
    await browser.close();
  });

  test("espera por quem para a meio da frase, e ouve quem se cala e continua", async () => {
    const file = join(dir, "pausas.wav");
    writeFileSync(file, scene(45, [10, QUESTION], [10 + QUESTION.length / RATE + 0.9, OVER], [24, QUESTION], [24 + QUESTION.length / RATE + 0.9, OVER]));
    // Na primeira vez a frase ficou no ar, e na segunda parecia acabada.
    voice.expect("Astro, me lembra amanhã", "Astro, me lembra amanhã de regar as plantas.", "Astro, liga a música.", "Às dez.");
    answer("Me lembra amanhã de regar as plantas.", { text: "Fica o lembrete." });
    // Vem primeiro: a continuação traz também o que se disse antes da pausa.
    answer('Antes disse: "Liga a música."', { text: "Às dez, a música." });
    answer("Liga a música.", { text: "Já está a tocar.", pauseMs: 3_000 });
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const talk = await (await browser.newContext(screen.options)).newPage();
    watchErrors(talk, serve.origin);
    await talk.goto(`${serve.origin}/astro/`);
    await pair(talk);
    await startAnew(talk);
    const heard = voice.heard.length;
    await listen(talk);
    await talk.locator(".said", { hasText: "Me lembra amanhã de regar as plantas." }).waitFor({ state: "attached" });
    assert.equal(voice.heard.length, heard + 2, "transcreveu na pausa e no fim");
    await talk.locator(".said", { hasText: "Às dez." }).waitFor({ state: "attached" });
    assert.deepEqual(await talk.locator(".said").allInnerTexts(), ["Me lembra amanhã de regar as plantas.", "Liga a música.", "Às dez."]);
    await until("responder às duas partes juntas", () => voice.spoken.includes("Às dez, a música."));
    assert.match(model.lastRequest(), /Ainda NÃO fez nada do que ela pediu ao princípio/);
    assert.ok(!voice.spoken.includes("Já está a tocar."), "a resposta à primeira metade não se ouve");
    await browser.close();
  });

  test("um ruído que parece o nome não deixa a resposta à espera", async () => {
    const file = join(dir, "engano.wav");
    writeFileSync(file, scene(45, [10, QUESTION], [10 + QUESTION.length / RATE + 1.2, QUESTION.slice(0, 0.55 * RATE)]));
    voice.expect("Astro, conta os carros da rua.");
    answer("Conta os carros da rua.", { text: "Vejo só três carros.", pauseMs: 500 });
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const talk = await (await browser.newContext(screen.options)).newPage();
    watchErrors(talk, serve.origin);
    await talk.goto(`${serve.origin}/astro/`);
    await pair(talk);
    await startAnew(talk);
    const [heard, before] = [voice.heard.length, gw.log().length];
    await listen(talk);
    const find = () => /primeira frase (\d+), primeiro som (\d+)/.exec(gw.log().slice(before));
    await until("dizer a resposta", () => find() !== null);
    const [text, first] = find()!.slice(1).map(Number);
    const seconds = voice.heard.slice(heard).map((h) => h.length / RATE);
    assert.ok(seconds.length >= 2 && Math.max(...seconds) < 3, `gravações de ${seconds.join(", ")} s: o ruído ouve-se, e não se fica à espera`);
    assert.ok(first! - text! < 2_500, `esperou ${first! - text!} ms pela voz`);
    assert.equal(await talk.locator(".said").count(), 1);
    await browser.close();
  });

  test("numa conversa aberta só ouve quem chamou, e o nome deixa entrar outra pessoa", async () => {
    const file = join(dir, "pessoas.wav");
    writeFileSync(file, scene(50, [10, QUESTION], [19, OVER], [26, QUESTION]));
    const [owner, other] = [[1, 0.2, 0], [0, 0.2, 1]];
    voice.expect({ text: "Astro, que horas é a reunião?", voice: owner }, { text: "Passa o sal, por favor.", voice: other }, { text: "Astro, e amanhã, será que vai chover?", voice: other });
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const talk = await (await browser.newContext(screen.options)).newPage();
    watchErrors(talk, serve.origin);
    await talk.goto(`${serve.origin}/astro/`);
    await pair(talk);
    await startAnew(talk);
    await listen(talk);
    await talk.locator(".reply:not(.live)", { hasText: "Amanhã não chove." }).waitFor({ state: "attached", timeout: 45_000 });
    assert.deepEqual(await talk.locator(".said").allInnerTexts(), ["Que horas é a reunião?", "E amanhã, será que vai chover?"]);
    assert.match(gw.log(), /numa conversa aberta: outra-voz/);
    await browser.close();
  });

  test("enquanto pensa, “como vai isso?” tem resposta e não deita fora o que se pediu", async () => {
    const file = join(dir, "andamento.wav");
    writeFileSync(file, scene(45, [10, QUESTION], [19, QUESTION]));
    voice.expect("Astro, conta uma história comprida.");
    answer("Conta uma história comprida.", { text: "Era uma vez um robô.", waitMs: 14_000 });
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const talk = await (await browser.newContext(screen.options)).newPage();
    watchErrors(talk, serve.origin);
    await talk.goto(`${serve.origin}/astro/`);
    await pair(talk);
    await startAnew(talk);
    const spoken = voice.spoken.length;
    await listen(talk);
    await talk.locator(".said", { hasText: "Conta uma história comprida." }).waitFor({ state: "attached" });
    voice.onlyHears("Astro, como vai isso?");
    await until("dizer que ainda está nisso", () => voice.spoken.slice(spoken).some((line) => /^Ainda estou nisso, há \d+ segundos\.$/.test(line)));
    voice.onlyHears();
    await until("dizer a resposta", () => voice.spoken.slice(spoken).includes("Era uma vez um robô."));
    assert.deepEqual(await talk.locator(".said").allInnerTexts(), ["Conta uma história comprida."]);
    await browser.close();
  });

  test("três vezes seguidas que não era com ele, e a conversa acaba", async () => {
    const file = join(dir, "televisao.wav");
    writeFileSync(file, scene(60, [10, QUESTION], [18, OVER], [25, OVER], [32, OVER]));
    voice.expect("Astro, que horas é a reunião?", "O avançado passou a bola.", "Remate para fora.", "E acaba a primeira parte.");
    for (const line of ["O avançado passou a bola.", "Remate para fora.", "E acaba a primeira parte."]) answer(line, { text: "…" });
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const talk = await (await browser.newContext(screen.options)).newPage();
    watchErrors(talk, serve.origin);
    await talk.goto(`${serve.origin}/astro/`);
    await pair(talk);
    await startAnew(talk);
    await listen(talk);
    await talk.locator(".said", { hasText: "Remate para fora." }).waitFor({ state: "attached", timeout: 45_000 });
    await mode(talk, "open");
    await talk.locator(".said", { hasText: "E acaba a primeira parte." }).waitFor({ state: "attached", timeout: 20_000 });
    await mode(talk, "waiting", 10_000);
    await browser.close();
  });

  test(`a escuta também corre no ${IPHONE.name}`, async () => {
    voice.expect("Astro, que horas é a reunião?");
    voice.speakFor(1);
    const browser = await IPHONE.launch();
    browsers.push(browser);
    const context = await browser.newContext(IPHONE.options);
    const phone = await context.newPage();
    const origin = `http://127.0.0.1:${gw.port}`;
    watchErrors(phone, origin);
    // Este motor de testes não tem microfone: o som entra por aqui, e o resto do caminho é o real.
    await phone.addInitScript((audio) => {
      const open = async () => {
        const context = new AudioContext();
        const source = context.createBufferSource();
        source.buffer = await context.decodeAudioData(Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)).buffer);
        const out = context.createMediaStreamDestination();
        source.connect(out);
        source.start();
        return out.stream;
      };
      // No próprio navigator, e não no objeto que lá está: o WebKit pode recriá-lo e perder a alteração.
      Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: open } });
    }, scene(20, [9, QUESTION]).toString("base64"));
    await phone.goto(`${origin}/astro/`);
    await pair(phone);
    await startAnew(phone);
    await listen(phone);
    await mode(phone, "waiting", 15_000);
    await shot(phone, "iphone-voz-espera");
    await mode(phone, "hearing");
    await shot(phone, "iphone-voz-ouvir");
    await phone.locator(".reply:not(.live)", { hasText: "Já são quase três da tarde." }).waitFor({ state: "attached" });
  });

  test("“ASTRO, para tudo” cala-o, para tudo sem passar pelo modelo e confirma em voz alta", async () => {
    const file = join(dir, "parar.wav");
    writeFileSync(file, scene(40, [10, QUESTION], [20, QUESTION]));
    // Conforme a certeza do detetor, ouve-se uma ou duas vezes: primeiro para confirmar o nome, e depois tudo.
    voice.expect("Astro, que horas é a reunião?", "Astro, para tudo!", "Astro, para tudo!");
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const target = await (await browser.newContext(screen.options)).newPage();
    watchErrors(target, serve.origin);
    await target.goto(`${serve.origin}/astro/`);
    await pair(target);
    await startAnew(target);
    const spoken = voice.spoken.length;
    await listen(target);
    await until("preparar as frases", () => voice.spoken.length >= spoken + 5);
    voice.speakFor(20);
    await until("dizer a resposta", () => voice.spoken.slice(spoken).includes("Já são quase três da tarde."));
    await mode(target, "speaking");
    await target.getByText("O ASTRO está parado.").waitFor({ timeout: 20_000 });
    const asked = model.requestCount();
    await mode(target, "speaking");
    await mode(target, "waiting", 10_000);
    assert.equal(await target.locator(".said").count(), 1, "a ordem não vai para a conversa");
    assert.equal(model.requestCount(), asked);
    assert.equal((await gw.invoke("sessions_list")).status, 403);
    await browser.close();
  });

  test("a página não fez pedidos para fora nem teve erros", () => {
    assert.deepEqual(errors, []);
  });
});
