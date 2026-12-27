import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const MEANING = "Xenova/multilingual-e5-base/resolve/1ec9243030a27d1a115d5c340572074c125b58b2";
const RERANK = "onnx-community/bge-reranker-v2-m3-ONNX/resolve/6f5ff65298512715a1e669753bc754d2bc8f367b";

/** Versões e conteúdos fixos. Mudar o modelo de significado obriga a mudar o `id` e a recalcular os vetores. */
export const MODEL = {
  id: "multilingual-e5-base-q8@1ec92430",
  files: [
    { name: "model.onnx", from: MEANING, path: "onnx/model_quantized.onnx", sha256: "df7a9a29309e3ad491e1783adf8baee710262cc06079c7cbab63c630277fac94" },
    { name: "tokenizer.json", from: MEANING, path: "tokenizer.json", sha256: "62c24cdc13d4c9952d63718d6c9fa4c287974249e16b7ade6d5a85e7bbb75626" },
    { name: "tokenizer_config.json", from: MEANING, path: "tokenizer_config.json", sha256: "efb5c0d09722e5fe59a462cd2a9976ee216d55b037597d997cd3fe833216da15" },
    { name: "reranker/model.onnx", from: RERANK, path: "onnx/model_int8.onnx", sha256: "912fc1215c2dbff6499700534bd8d31253af01573861abbfc43afd1fab6cce5d" },
    { name: "reranker/tokenizer.json", from: RERANK, path: "tokenizer.json", sha256: "8bf8afbfd11306bd872018c53bfdf2e160a56f8edbcf49933324404791c148d3" },
    { name: "reranker/tokenizer_config.json", from: RERANK, path: "tokenizer_config.json", sha256: "b87c8703482b0300d3da30e201519aa641f6a450f5eb5bf1e624afbf70c74d80" },
  ],
} as const;

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Descarrega o que faltar (cerca de 900 MB) e só guarda ficheiros com o conteúdo esperado. */
export async function downloadModel(dir: string, get: (url: string) => Promise<Response> = fetch): Promise<void> {
  for (const file of MODEL.files) {
    const target = join(dir, file.name);
    if (existsSync(target) && sha256(readFileSync(target)) === file.sha256) continue;
    const response = await get(`https://huggingface.co/${file.from}/${file.path}`);
    if (!response.ok) throw new Error(`Não foi possível descarregar ${file.name}: HTTP ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    if (sha256(data) !== file.sha256) throw new Error(`O checksum de ${file.name} não é o esperado.`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(`${target}.tmp`, data);
    renameSync(`${target}.tmp`, target);
  }
}
