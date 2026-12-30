/** Cria dist/: o plugin, os programas à parte que abrem e fazem documentos, o leitor de PDF em WebAssembly e a letra dos PDFs. */
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

process.chdir(import.meta.dirname);
await build({
  entryPoints: { index: "src/index.ts", "pdf.worker": "src/pdf.worker.ts" }, outdir: "dist",
  bundle: true, platform: "node", format: "esm", target: "node24", external: ["openclaw", "openclaw/*"],
  // A biblioteca que faz o .zip ainda usa require.
  banner: { js: 'import { createRequire as astroRequire } from "node:module"; const require = astroRequire(import.meta.url);' },
});
await build({
  entryPoints: { "office.worker": "src/office.worker.ts" }, outdir: "dist",
  bundle: true, platform: "node", format: "esm", target: "node24",
  banner: { js: 'import { createRequire as astroRequire } from "node:module"; const require = astroRequire(import.meta.url);' },
});
const { metafile } = await build({
  metafile: true,
  entryPoints: { "make.worker": "src/make.worker.ts" }, outdir: "dist",
  bundle: true, platform: "node", format: "esm", target: "node24", minify: true, legalComments: "none",
  // As bibliotecas que fazem os ficheiros ainda usam require.
  banner: { js: 'import { createRequire as astroRequire } from "node:module"; const require = astroRequire(import.meta.url); const __dirname = import.meta.dirname; const __filename = import.meta.filename;' },
});
// O leitor procura-o ao lado do programa, com este nome.
const WASM = "pdfium.esm.wasm";
copyFileSync(join(dirname(fileURLToPath(import.meta.resolve("clawpdf"))), "vendor", WASM), join("dist", WASM));
// A biblioteca das letras lê esta tabela ao lado do programa, e sem ela nenhum PDF se fazia na VM.
const letters = Object.keys(metafile.inputs).find((path) => /unicode-properties\/(?!.*node_modules)/.test(path));
if (!letters) throw new Error("não encontrei a tabela de letras dos PDFs");
copyFileSync(`${/^.*unicode-properties\//.exec(letters)![0]}data.trie`, "dist/data.trie");
mkdirSync("dist/letra", { recursive: true });
const letra = join(dirname(fileURLToPath(import.meta.resolve("pdfmake"))), "../fonts/Roboto");
for (const name of ["Regular", "Medium", "Italic", "MediumItalic"]) copyFileSync(join(letra, `Roboto-${name}.ttf`), `dist/letra/Roboto-${name}.ttf`);
