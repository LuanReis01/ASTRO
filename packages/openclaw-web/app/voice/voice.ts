import type { Reply, Store } from "../store.ts";
import type { EarMessage } from "./ear.worker.ts";
import { Mouth, type Sound } from "./mouth.ts";
import { loudness, toWavBase64 } from "./sound.ts";
import { Turn, type TurnEvent } from "./turn.ts";
import { afterName, isEcho, isHush, Sentences } from "./words.ts";

export type Mode =
  | "off" | "starting"
  /** À espera da palavra. */
  | "waiting"
  | "hearing" | "thinking" | "speaking"
  /** O navegador só deixa tocar e ouvir som depois de um toque na página. */
  | "blocked"
  /** Outra janela deste navegador já está a ouvir. */
  | "elsewhere";

export interface VoiceState {
  readonly mode: Mode;
  readonly problem: string | undefined;
}

/**
 * A partir de MAYBE pode ter sido a palavra: grava calado e a transcrição decide. A partir de SURE
 * reage logo. Ver docs/adr/0011-palavra-astro.md.
 */
export const MAYBE = 0.2;
export const SURE = 0.6;
/** Sem resposta ao fim deste tempo, avisa que está a tratar do pedido. */
const PATIENCE_MS = 2500;
const WAIT = ["Um instante.", "Deixa eu ver.", "Já estou vendo."];
const NEEDS_APPROVAL = "Preciso da sua autorização na tela.";
const SETTING = "astro.voz";

const REASONS: Readonly<Record<string, string>> = {
  NotAllowedError: "O navegador não deixou usar o microfone. Autorize o microfone para esta página e tente de novo.",
  NotFoundError: "Não encontrei nenhum microfone neste dispositivo.",
  NotReadableError: "O microfone está sendo usado por outro programa.",
};

/** Conversa falada: ouve a palavra, envia o pedido, diz a resposta e cala-se quando a pessoa fala. */
export class Voice {
  readonly #store: Store;
  readonly #watchers = new Set<() => void>();
  #state: VoiceState = { mode: "off", problem: undefined };
  #session: AbortController | undefined;
  #context: AudioContext | undefined;
  #mouth: Mouth | undefined;
  #analyser: AnalyserNode | undefined;
  #turn = new Turn(MAYBE, SURE);
  #cancelsEcho = false;
  #listeningTo = 0;
  /** O pedido falado que está a ser respondido. */
  #asked: { readonly id: string; readonly sentences: Sentences } | undefined;
  /** A conversa do último pedido falado. */
  #chat: string | undefined;
  /** Muda a cada pedido, para deitar fora transcrições atrasadas. */
  #request = 0;
  #transcribing = false;
  #called = false;
  /** Avisos à espera de silêncio. */
  #announcements: string[] = [];
  #patience: ReturnType<typeof setTimeout> | undefined;
  readonly #ready = new Map<string, Sound>();
  /** A transcrição adiantada, feita enquanto se confirma que a pessoa acabou de falar. */
  #early: { readonly id: string; readonly text: Promise<string> } | undefined;

  constructor(store: Store) {
    this.#store = store;
    store.follow((reply) => this.#reply(reply));
    store.watch(() => this.#moved());
  }

  readonly get = (): VoiceState => this.#state;
  readonly watch = (watcher: () => void) => {
    this.#watchers.add(watcher);
    return () => { this.#watchers.delete(watcher); };
  };

  /** Volume da pessoa e do ASTRO agora, para a esfera. */
  levels(): { readonly person: number; readonly astro: number } {
    const analyser = this.#analyser;
    if (!analyser || !this.#mouth?.audible) return { person: this.#listeningTo, astro: 0 };
    const samples = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(samples);
    return { person: this.#listeningTo, astro: loudness(samples) };
  }

  /**
   * Se da última vez ficou a ouvir, volta a ouvir ao abrir a página. Com "?ouvir" no endereço, a
   * palavra já foi dita a outro programa, como os Atalhos do iPhone, e ouve logo o pedido.
   */
  restore(): void {
    const address = new URL(location.href);
    if (address.searchParams.has("ouvir")) {
      address.searchParams.delete("ouvir");
      history.replaceState(null, "", address);
      this.#called = true;
      void this.start();
    } else if (localStorage.getItem(SETTING) === "1") void this.start();
  }

  stop(): void {
    localStorage.removeItem(SETTING);
    this.#close();
    this.#set({ mode: "off", problem: undefined });
  }

  async start(): Promise<void> {
    this.#close();
    const session = (this.#session = new AbortController());
    const { signal } = session;
    localStorage.setItem(SETTING, "1");
    this.#set({ mode: "starting", problem: undefined });
    try {
      await this.#onlyHere(signal);
      if (!signal.aborted) await this.#open(signal);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      this.#close();
      const name = error instanceof DOMException ? error.name : "";
      this.#set({ mode: "off", problem: REASONS[name] ?? "Não consegui ligar a voz neste navegador." });
    }
  }

  #set(change: Partial<VoiceState>): void {
    const next = { ...this.#state, ...change };
    if (next.mode === this.#state.mode && next.problem === this.#state.problem) return;
    this.#state = next;
    for (const watcher of this.#watchers) watcher();
  }

  #close(): void {
    this.#session?.abort();
    this.#session = undefined;
    this.#forget();
    this.#mouth?.quiet();
    this.#mouth = undefined;
    this.#turn = new Turn(MAYBE, SURE);
    this.#listeningTo = 0;
    this.#transcribing = false;
    this.#early = undefined;
    this.#request += 1;
    this.#announcements = [];
    this.#ready.clear();
    this.#analyser = undefined;
    this.#context = undefined;
  }

  /** Duas janelas a ouvir responderiam as duas. Fica a primeira, e a outra espera pela vez. */
  async #onlyHere(signal: AbortSignal): Promise<void> {
    const hold = () => new Promise<void>((free) => signal.addEventListener("abort", () => free(), { once: true }));
    const first = await new Promise<boolean>((ok) => {
      void navigator.locks.request("astro-voz", { ifAvailable: true }, (lock) => {
        ok(lock !== null);
        return lock ? hold() : undefined;
      });
    });
    if (first || signal.aborted) return;
    this.#set({ mode: "elsewhere" });
    await new Promise<void>((ok, fail) => {
      navigator.locks.request("astro-voz", { signal }, () => { ok(); return hold(); }).catch(fail);
    });
    this.#set({ mode: "starting" });
  }

  async #open(signal: AbortSignal): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const track = stream.getAudioTracks()[0]!;
    signal.addEventListener("abort", () => track.stop(), { once: true });
    if (signal.aborted) return track.stop();
    this.#cancelsEcho = Boolean(track.getSettings().echoCancellation);

    const context = (this.#context = new AudioContext());
    signal.addEventListener("abort", () => void context.close(), { once: true });
    const analyser = (this.#analyser = context.createAnalyser());
    analyser.fftSize = 1024;
    analyser.connect(context.destination);
    this.#mouth = new Mouth(context, analyser, (text, stop) => this.#store.speak(text, stop), () => this.#settle());

    const ear = new Worker(new URL("ear.js", location.href), { type: "module" });
    signal.addEventListener("abort", () => ear.terminate(), { once: true });
    await context.audioWorklet.addModule(new URL("microphone.js", location.href));
    await new Promise<void>((ok, fail) => {
      ear.onmessage = ({ data }: MessageEvent<EarMessage>) => (data.kind === "ready" ? ok() : fail(new Error(data.kind)));
      ear.onerror = (event) => fail(new Error(event.message));
    });
    if (signal.aborted) return;
    ear.onmessage = ({ data }: MessageEvent<EarMessage>) => {
      if (signal.aborted) return;
      if (data.kind === "heard") return this.#hear(data);
      if (data.kind === "failed") this.#fail(data.reason);
    };
    ear.onerror = (event) => this.#fail(event.message);

    const microphone = new AudioWorkletNode(context, "microfone", { numberOfOutputs: 1 });
    microphone.port.onmessage = ({ data }: MessageEvent<Float32Array>) => ear.postMessage(data, [data.buffer]);
    // Sem ligação à saída, alguns navegadores não o deixam correr. Só envia silêncio.
    context.createMediaStreamSource(stream).connect(microphone).connect(context.destination);

    // O sistema tira o microfone numa chamada, ou quando se desliga o auricular.
    track.addEventListener("ended", () => { if (!signal.aborted) void this.start(); }, { once: true });
    const wake = () => { if (context.state !== "running") void context.resume(); };
    const options = { signal };
    addEventListener("pointerdown", wake, options);
    addEventListener("keydown", wake, options);
    document.addEventListener("visibilitychange", () => { wake(); void this.#keepScreen(signal); }, options);
    context.addEventListener("statechange", () => this.#settle(), options);
    void context.resume();
    void this.#keepScreen(signal);
    if (this.#called) {
      this.#called = false;
      this.#chime();
      this.#take(this.#turn.begin());
    }
    this.#settle();
    void this.#prepare(signal);
  }

  /** No telemóvel, o ecrã apagado corta o microfone. Enquanto a página está à vista, fica aceso. */
  async #keepScreen(signal: AbortSignal): Promise<void> {
    if (!matchMedia("(hover: none)").matches || document.visibilityState !== "visible") return;
    const lock = await navigator.wakeLock?.request("screen").catch(() => undefined);
    if (signal.aborted) void lock?.release();
    else signal.addEventListener("abort", () => void lock?.release(), { once: true });
  }

  #fail(reason: string): void {
    console.error(reason);
    this.#close();
    this.#set({ mode: "off", problem: "A escuta parou de funcionar. Ligue de novo." });
  }

  /** Pede de avanço as frases que têm de sair logo. */
  async #prepare(signal: AbortSignal): Promise<void> {
    for (const text of [...WAIT, NEEDS_APPROVAL]) {
      if (signal.aborted || this.#ready.has(text)) continue;
      // Sem ligação, fica para o pedido seguinte.
      const sound = this.#mouth?.prepare(text);
      if (!await sound?.whole || !sound || signal.aborted) return;
      this.#ready.set(text, sound);
    }
  }

  /** O modo segue o que está mesmo a acontecer. */
  #settle(): void {
    const context = this.#context;
    if (!context || !this.#session) return;
    this.#set({
      mode: context.state !== "running" ? "blocked"
        : this.#turn.listening ? "hearing"
        : this.#mouth?.audible ? "speaking"
        : this.#transcribing || this.#asked || this.#mouth?.busy ? "thinking"
        : "waiting",
    });
    if (this.#state.mode !== "waiting" || this.#mouth?.busy) return;
    const announcement = this.#announcements.shift();
    if (announcement === undefined) return;
    this.#chat = this.#store.get().current;
    this.#chime();
    this.#mouth?.say(announcement);
  }

  #hear({ step, heard }: Extract<EarMessage, { kind: "heard" }>): void {
    this.#listeningTo = loudness(step);
    const event = this.#turn.hear(step, heard, this.#cancelsEcho && this.#mouth?.audible === true);
    if (event) this.#take(event);
  }

  #take(event: TurnEvent): void {
    if (event.kind === "lull") {
      const id = crypto.randomUUID();
      const text = this.#store.hear(toWavBase64(event.audio), id);
      // Se falhar, tenta-se outra vez com a gravação completa.
      text.catch(() => undefined);
      this.#early = { id, text };
      return;
    }
    if (event.kind === "resumed") return void (this.#early = undefined);
    if (event.kind === "said") return void this.#understand(event);
    if (event.sure) {
      this.#mouth?.pause();
      this.#set({ problem: undefined });
      if (event.named) this.#chime();
    }
    this.#settle();
  }

  async #understand({ audio, named }: Extract<TurnEvent, { kind: "said" }>): Promise<void> {
    const request = ++this.#request;
    const early = this.#early;
    this.#early = undefined;
    const id = early?.id ?? crypto.randomUUID();
    this.#transcribing = true;
    this.#settle();
    let heard = "";
    try {
      const again = () => this.#store.hear(toWavBase64(audio), id);
      heard = await (early ? early.text.catch(again) : again());
    } catch (error) {
      console.error(error);
      if (request === this.#request) this.#set({ problem: "Não consegui entender o áudio: o serviço de voz não respondeu." });
    }
    if (request !== this.#request) return;
    this.#transcribing = false;

    const wanted = named ? afterName(heard) : isEcho(heard, this.#mouth?.saying ?? "") ? undefined : heard;
    if (!wanted) {
      // Não era para o ASTRO: continua o que estava a dizer.
      this.#mouth?.resume();
      return this.#settle();
    }
    this.#mouth?.quiet();
    this.#forget();
    const running = this.#store.get().run !== undefined;
    if (running) await this.#store.stop();
    if (isHush(wanted)) return this.#settle();

    this.#asked = { id, sentences: new Sentences() };
    this.#chat = this.#store.get().current;
    this.#patience = setTimeout(() => this.#sayReady(WAIT[Math.floor(Math.random() * WAIT.length)]!), PATIENCE_MS);
    this.#settle();
    if (this.#session) void this.#prepare(this.#session.signal);
    if (await this.#store.send(wanted, id)) return;
    if (this.#asked?.id !== id) return;
    this.#forget();
    this.#set({ problem: "Não consegui enviar o pedido. Ele está na conversa, para tentar de novo." });
    this.#settle();
  }

  /** Diz um aviso em voz alta, se estiver a ouvir. Não interrompe ninguém: espera pelo fim da conversa. */
  announce(text: string): void {
    const { mode } = this.#state;
    if (mode === "off" || mode === "elsewhere") return;
    this.#announcements.push(text);
    this.#settle();
  }

  #sayReady(text: string): void {
    const sound = this.#ready.get(text);
    if (sound) this.#mouth?.say(text, sound);
  }

  #forget(): void {
    clearTimeout(this.#patience);
    this.#asked = undefined;
  }

  #reply({ id, text, done, problem, needsApproval }: Reply): void {
    const asked = this.#asked;
    if (!asked || (id !== undefined && asked.id !== id)) return;
    if (needsApproval) {
      clearTimeout(this.#patience);
      return this.#sayReady(NEEDS_APPROVAL);
    }
    const sentences = text === undefined ? [] : asked.sentences.push(text);
    if (done) sentences.push(...asked.sentences.end());
    if (problem) sentences.push(problem);
    if (sentences.length || done) clearTimeout(this.#patience);
    for (const sentence of sentences) this.#mouth?.say(sentence);
    if (done) this.#asked = undefined;
    this.#settle();
  }

  /** Quem abre outra conversa já não quer ouvir esta. */
  #moved(): void {
    const { current } = this.#store.get();
    if (current === this.#chat || (!this.#asked && !this.#mouth?.busy)) return;
    // Uma conversa nova só ganha nome quando o pedido chega.
    if (this.#chat === undefined) return void (this.#chat = current);
    this.#forget();
    this.#mouth?.quiet();
  }

  /** Dois tons curtos e baixos: pode falar. */
  #chime(): void {
    const context = this.#context;
    if (!context) return;
    const at = context.currentTime;
    for (const [i, frequency] of [660, 880].entries()) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      const start = at + i * 0.09;
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.06, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      tone.connect(gain).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.15);
    }
  }
}
