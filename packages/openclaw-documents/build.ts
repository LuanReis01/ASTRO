/** Cria dist/: o plugin, o processo à parte que abre os PDFs e o leitor de PDF em WebAssembly. */
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(import.meta.dirname);
await build({
  entryPoints: { index: "src/index.ts", "pdf.worker": "src/pdf.worker.ts" }, outdir: "dist",
  bundle: true, platform: "node", format: "esm", target: "node24", external: ["openclaw", "openclaw/*"],
});
// O leitor procura-o ao lado do programa, com este nome.
const WASM = "pdfium.esm.wasm";
copyFileSync(join(dirname(fileURLToPath(import.meta.resolve("clawpdf"))), "vendor", WASM), join("dist", WASM));
