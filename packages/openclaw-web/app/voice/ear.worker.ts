import * as ort from "onnxruntime-web/wasm";
import { Detector, FEATURES, type Heard } from "./detector.ts";

/** O que o trabalhador diz à página: está pronto, não conseguiu, ou o que ouviu num passo. */
export type EarMessage =
  | { readonly kind: "ready" }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "heard"; readonly step: Float32Array; readonly heard: Heard };

/** Um passo de som, ou o que se aprendeu da voz do dono. */
export type EarOrder = Float32Array | { readonly personal: Float32Array | undefined };

/** Passos que podem ficar à espera. Mais do que isto, o aparelho não acompanha e o som é deitado fora. */
const BACKLOG = 25;
const scope = self as unknown as { postMessage(message: EarMessage, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<EarOrder>) => void) | null };

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { wasm: new URL("ort.wasm", location.href).href };

const only = (outputs: ort.InferenceSession.OnnxValueMapType, name: string) => outputs[name]!.data as Float32Array;
const floats = (data: Float32Array, ...dims: number[]) => new ort.Tensor("float32", data, dims);

async function load(): Promise<Detector> {
  const open = (name: string) => ort.InferenceSession.create(new URL(name, location.href).href, { executionProviders: ["wasm"] });
  const [mel, features, wake, voice] = await Promise.all(["mel.onnx", "features.onnx", "astro.onnx", "voice.onnx"].map(open));
  const [melIn, featuresIn, wakeIn] = [mel!, features!, wake!].map((session) => session.inputNames[0]!);
  const [melOut, featuresOut, wakeOut] = [mel!, features!, wake!].map((session) => session.outputNames[0]!);
  const shape = wake!.inputMetadata[0];
  const wakeWindow = shape?.isTensor ? Number(shape.shape[1]) : 0;
  const rate = new ort.Tensor("int64", BigInt64Array.of(16_000n), []);
  let state = { h: floats(new Float32Array(128), 2, 1, 64), c: floats(new Float32Array(128), 2, 1, 64) };

  return new Detector({
    wakeWindow,
    mel: async (samples) => only(await mel!.run({ [melIn!]: floats(samples, 1, samples.length) }), melOut!),
    features: async (mels) => only(await features!.run({ [featuresIn!]: floats(mels, 1, 76, 32, 1) }), featuresOut!),
    wake: async (window) => only(await wake!.run({ [wakeIn!]: floats(window, 1, wakeWindow, FEATURES) }), wakeOut!)[0]!,
    voice: async (samples) => {
      const out = await voice!.run({ input: floats(samples, 1, samples.length), sr: rate, ...state });
      state = { h: out["hn"] as ort.TypedTensor<"float32">, c: out["cn"] as ort.TypedTensor<"float32"> };
      return only(out, "output")[0]!;
    },
  });
}

const waiting: Float32Array[] = [];
let busy = true;

load().then((detector) => {
  const work = async () => {
    busy = true;
    for (let step = waiting.shift(); step; step = waiting.shift()) {
      const heard = await detector.hear(step);
      scope.postMessage({ kind: "heard", step, heard }, [step.buffer]);
    }
    busy = false;
  };
  const fail = (error: unknown) => scope.postMessage({ kind: "failed", reason: String(error) });
  scope.onmessage = ({ data }) => {
    if (!(data instanceof Float32Array)) return void (detector.personal = data.personal);
    waiting.push(data);
    if (waiting.length > BACKLOG) waiting.shift();
    if (!busy) work().catch(fail);
  };
  busy = false;
  scope.postMessage({ kind: "ready" });
}, (error: unknown) => scope.postMessage({ kind: "failed", reason: String(error) }));
