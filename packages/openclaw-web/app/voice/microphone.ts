import type { EarMessage, EarOrder } from "./ear.worker.ts";
import { isHidden, isPhone, shown } from "../phone.ts";
import type { Step } from "./personal.ts";

export interface Microphone {
  readonly context: AudioContext;
  /** Passa a reconhecer também esta voz. */
  learn(personal: Float32Array | undefined): void;
}

interface Listener {
  hear(step: Step): void;
  fail(reason: string): void;
  /** O sistema tirou o microfone, por exemplo numa chamada. */
  lost(): void;
}

const REASONS: Readonly<Record<string, string>> = {
  NotAllowedError: "O navegador não deixou usar o microfone. Autorize o microfone para esta página e tente de novo.",
  NotFoundError: "Não encontrei nenhum microfone neste dispositivo.",
  NotReadableError: "O microfone está sendo usado por outro programa.",
};
export const reason = (error: unknown): string | undefined => REASONS[error instanceof DOMException ? error.name : ""];

/** Tempo que se dá ao telemóvel para devolver o microfone quando a página volta a estar à vista. */
const RETURN_MS = 2_000;

/** Liga o microfone aos modelos da escuta. Sem resultado, foi interrompido por `signal`, que também o desliga. */
export async function openMicrophone(signal: AbortSignal, listener: Listener): Promise<Microphone | undefined> {
  // Com a página escondida, o iPhone recusa o microfone.
  if (isPhone()) await shown(signal);
  if (signal.aborted) return undefined;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const track = stream.getAudioTracks()[0]!;
  signal.addEventListener("abort", () => track.stop(), { once: true });
  if (signal.aborted) return void track.stop();

  const context = new AudioContext();
  signal.addEventListener("abort", () => void context.close(), { once: true });
  const ear = new Worker(new URL("ear.js", location.href), { type: "module" });
  signal.addEventListener("abort", () => ear.terminate(), { once: true });
  await context.audioWorklet.addModule(new URL("microphone.js", location.href));
  await new Promise<void>((ok, fail) => {
    ear.onmessage = ({ data }: MessageEvent<EarMessage>) => (data.kind === "ready" ? ok() : fail(new Error(data.kind)));
    ear.onerror = (event) => fail(new Error(event.message));
  });
  if (signal.aborted) return undefined;
  ear.onmessage = ({ data }: MessageEvent<EarMessage>) => {
    if (signal.aborted) return;
    if (data.kind === "heard") listener.hear({ audio: data.step, heard: data.heard });
    if (data.kind === "failed") listener.fail(data.reason);
  };
  ear.onerror = (event) => listener.fail(event.message);

  const order = (message: EarOrder, transfer: Transferable[] = []) => ear.postMessage(message, transfer);
  const microphone = new AudioWorkletNode(context, "microfone", { numberOfOutputs: 1 });
  let arrived = 0;
  microphone.port.onmessage = ({ data }: MessageEvent<Float32Array>) => { arrived = performance.now(); order(data, [data.buffer]); };
  // Sem ligação à saída, alguns navegadores não o deixam correr. Só envia silêncio.
  context.createMediaStreamSource(stream).connect(microphone).connect(context.destination);
  track.addEventListener("ended", () => { if (!signal.aborted) listener.lost(); }, { once: true });

  const wake = () => { if (context.state !== "running") void context.resume(); };
  const options = { signal };
  // Num ecrã tátil, só o fim do toque é que autoriza o som.
  for (const kind of ["pointerdown", "pointerup", "click", "keydown"]) addEventListener(kind, wake, options);
  document.addEventListener("visibilitychange", () => {
    wake();
    void keepScreen(signal);
    if (!isPhone() || isHidden()) return;
    // Depois do ecrã bloqueado, de uma chamada ou de outra aplicação, o iPhone nem sempre devolve o microfone e o som.
    const back = performance.now();
    setTimeout(() => {
      if (signal.aborted || isHidden()) return;
      const state: string = context.state;
      if (track.muted || track.readyState === "ended" || state === "interrupted" || state === "running" && arrived < back) listener.lost();
    }, RETURN_MS);
  }, options);
  void context.resume();
  void keepScreen(signal);
  return { context, learn: (personal) => order({ personal }) };
}

/** No telemóvel, o ecrã apagado corta o microfone. Enquanto a página está à vista, fica aceso. */
async function keepScreen(signal: AbortSignal): Promise<void> {
  if (!matchMedia("(hover: none)").matches || document.visibilityState !== "visible") return;
  const lock = await navigator.wakeLock?.request("screen").catch(() => undefined);
  if (signal.aborted) void lock?.release();
  else signal.addEventListener("abort", () => void lock?.release(), { once: true });
}
