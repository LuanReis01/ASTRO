/** Transcreve uma pasta de gravações com o Parakeet do ASTRO e guarda o instante de cada sílaba: node align.ts PASTA PARTE DE_QUANTAS SAIDA.json */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { decode } from "../../voice/src/audio.ts";

const sherpa = createRequire(new URL("../../voice/package.json", import.meta.url))("sherpa-onnx-node");
const model = join(process.env["ASTRO_VOICE_MODEL_DIR"]!, "parakeet");
const [dir, part, parts, out] = process.argv.slice(2) as [string, string, string, string];
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: join(model, "encoder.int8.onnx"), decoder: join(model, "decoder.int8.onnx"), joiner: join(model, "joiner.int8.onnx") },
    tokens: join(model, "tokens.txt"), modelType: "nemo_transducer", numThreads: 1, provider: "cpu",
  },
});
const found: unknown[] = [];
for (const f of readdirSync(dir).sort().filter((_, i) => i % Number(parts) === Number(part))) {
  const samples = await decode(readFileSync(join(dir, f))).catch(() => undefined);
  if (!samples || samples.length > 16_000 * 25) continue;
  const stream = recognizer.createStream();
  stream.acceptWaveform({ samples, sampleRate: 16_000 });
  recognizer.decode(stream);
  const { text, tokens, timestamps } = recognizer.getResult(stream);
  found.push({ f, text, tokens, ts: timestamps });
}
writeFileSync(out, JSON.stringify(found));
