import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "Xenova/multilingual-e5-base";
const REVISION = "1ec9243030a27d1a115d5c340572074c125b58b2";

/** Versão e conteúdo fixos. Mudar de modelo obriga a mudar o `id` e a recalcular os vetores. */
export const MODEL = {
  id: "multilingual-e5-base-q8@1ec92430",
  files: [
    { name: "model.onnx", path: "onnx/model_quantized.onnx", sha256: "df7a9a29309e3ad491e1783adf8baee710262cc06079c7cbab63c630277fac94" },
    { name: "tokenizer.json", path: "tokenizer.json", sha256: "62c24cdc13d4c9952d63718d6c9fa4c287974249e16b7ade6d5a85e7bbb75626" },
    { name: "tokenizer_config.json", path: "tokenizer_config.json", sha256: "efb5c0d09722e5fe59a462cd2a9976ee216d55b037597d997cd3fe833216da15" },
  ],
} as const;

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Descarrega o que faltar (cerca de 300 MB) e só guarda ficheiros com o conteúdo esperado. */
export async function downloadModel(dir: string, get: (url: string) => Promise<Response> = fetch): Promise<void> {
  mkdirSync(dir, { recursive: true });
  for (const file of MODEL.files) {
    const target = join(dir, file.name);
    if (existsSync(target) && sha256(readFileSync(target)) === file.sha256) continue;
    const response = await get(`https://huggingface.co/${REPO}/resolve/${REVISION}/${file.path}`);
    if (!response.ok) throw new Error(`Não foi possível descarregar ${file.name}: HTTP ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    if (sha256(data) !== file.sha256) throw new Error(`O checksum de ${file.name} não é o esperado.`);
    writeFileSync(`${target}.tmp`, data);
    renameSync(`${target}.tmp`, target);
  }
}
