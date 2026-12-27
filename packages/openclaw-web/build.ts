/** Cria dist/: o plugin para o Gateway e a página para o navegador. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

process.chdir(import.meta.dirname);
const OUT = "dist/public";
mkdirSync(OUT, { recursive: true });

await build({
  entryPoints: ["src/index.ts"], outfile: "dist/index.js", bundle: true, platform: "node", format: "esm", target: "node24",
  external: ["openclaw", "openclaw/*"],
});
await build({
  entryPoints: { app: "app/main.tsx", sw: "app/sw.ts", ear: "app/voice/ear.worker.ts", microphone: "app/voice/worklet.ts" }, outdir: OUT,
  bundle: true, minify: true, format: "esm", target: ["safari17", "chrome137"], jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});

for (const file of ["index.html", "manifest.webmanifest", "icon.svg", "icon-180.png"]) copyFileSync(join("app", file), join(OUT, file));
const pack = (from: string, name: string) => writeFileSync(join(OUT, `${name}.gz`), gzipSync(readFileSync(from), { level: 9 }));
pack(join(dirname(createRequire(import.meta.url).resolve("onnxruntime-web/wasm")), "ort-wasm-simd-threaded.wasm"), "ort.wasm");
for (const model of ["mel.onnx", "features.onnx", "voice.onnx", "astro.onnx", "personal.bin"]) pack(join("models", model), model);
