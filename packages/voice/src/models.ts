import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

interface ModelFile {
  readonly name: string;
  readonly url: string;
  readonly sha256: string;
}

/** Ficheiros de uma versão fixa de um repositório do Hugging Face, guardados em `dir`. */
const files = (dir: string, from: string, sums: Readonly<Record<string, string>>): ModelFile[] =>
  Object.entries(sums).map(([path, sha256]) => ({ name: `${dir}/${path}`, url: `https://huggingface.co/${from}/${path}`, sha256 }));

/** Reconhecimento: Parakeet Ultra, CC BY 4.0. */
export const RECOGNIZER = files(
  "parakeet",
  "csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d",
  {
    "encoder.int8.onnx": "11c856ea0e80397aeff33bdb14ff80e7adf67d331da1797626a9c57b16aa1250",
    "decoder.int8.onnx": "1fab98fe6c12aded87d2da66272cc9e148d0a0044ce3850a12fe56302ec4a922",
    "joiner.int8.onnx": "8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2",
    "tokens.txt": "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
  },
);

/** As regras de pronúncia do espeak-ng para português do Brasil, comuns às vozes Piper. */
const PRONUNCIATION = files(
  "pronuncia",
  "csukuangfj/vits-piper-pt_BR-faber-medium/resolve/4f385076a8f9d5bc7b4cd9fea4dc77e6e8ca8167/espeak-ng-data",
  {
    phondata: "4e0288957874029a8c3c9f41a8f517ad4bf18127046decbdd4b9d1d6807ce3a3",
    phonindex: "3ca7b8fa3b42624e4b0f152707e7a39245fce569aa99ea47c055d9e622fcf0c4",
    phontab: "886f3fa402cb0ba73d483aa8ad000af47a6b7cc06293c75a97913fba68a530f6",
    intonations: "3f8af65fd3eda9759a10f021d61361c120871f463515229c925995c7f90918cc",
    pt_dict: "7e8398f15fa4a21db39a213381f28ec0d302b22663c644e865abb61a09c1b004",
    "lang/roa/pt-BR": "84dd4e34c970fadbe32211eadecfdfaab52432479c0911e43300da88a33398ba",
  },
);

const piper = (id: string, from: string, model: string, modelSum: string, tokensSum: string) => ({
  model,
  files: [...PRONUNCIATION, ...files(id, from, { [model]: modelSum, "tokens.txt": tokensSum })],
});

const PIPER_TOKENS = "e8a50ae0c75612d18cfcf3f90800dca79f961e3ed97f9574f3535194469187fd";

/** Vozes em português do Brasil. A dii tem licença só para uso não comercial. */
export const VOICES = {
  cadu: piper("cadu", "csukuangfj/vits-piper-pt_BR-cadu-medium/resolve/eb2a3d3b4184b5aa21dd5bfd9216225e6946284f",
    "pt_BR-cadu-medium.onnx", "b6318f52e2c7ed8a9ac90caec529180aad581958b31e90f99cf3690a830a8ed7", PIPER_TOKENS),
  faber: piper("faber", "csukuangfj/vits-piper-pt_BR-faber-medium/resolve/4f385076a8f9d5bc7b4cd9fea4dc77e6e8ca8167",
    "pt_BR-faber-medium.onnx", "39fb6b580d6d40a3230b7a9d0851d282074537b9694892b5b3cd90ff87c6cbb3",
    "2619c1a9de1bcf928162f40c583caf39368cfd6b2340c7bcad51dc634411ec36"),
  jeff: piper("jeff", "csukuangfj/vits-piper-pt_BR-jeff-medium/resolve/2c440443ed6fa45432e598f74ff64ea5d61b6e6b",
    "pt_BR-jeff-medium.onnx", "e5a8c799ee3782114eb788999a97f58fac5994f5444777d807d8930cb4c1cad7", PIPER_TOKENS),
  dii: piper("dii", "csukuangfj/vits-piper-pt_BR-dii-high/resolve/cec12143297927fca80fb070c93d84b907bdde5a",
    "pt_BR-dii-high.onnx", "0238b83d2c6f4a6690a256303cccd34e35aa28f1ee08cb53af6addb70c0401a7",
    "620e1aecf1a68fea3ba5850d137b0138fa2037c9b372dad13b95a2a215d0849a"),
} as const;

export type VoiceId = keyof typeof VOICES;
export const DEFAULT_VOICE: VoiceId = "cadu";

export function voiceId(name: string | undefined): VoiceId {
  if (!name) return DEFAULT_VOICE;
  if (!Object.hasOwn(VOICES, name)) throw new Error(`Voz desconhecida: ${name}. Há estas: ${Object.keys(VOICES).join(", ")}.`);
  return name as VoiceId;
}

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/** Descarrega o que faltar e só deixa no lugar ficheiros com o conteúdo esperado. */
export async function download(
  dir: string,
  wanted: readonly ModelFile[],
  get: (url: string) => Promise<Response> = fetch,
): Promise<void> {
  for (const file of wanted) {
    const target = join(dir, file.name);
    if (existsSync(target) && (await sha256(target)) === file.sha256) continue;
    const response = await get(file.url);
    if (!response.ok || !response.body) throw new Error(`Não foi possível descarregar ${file.name}: HTTP ${response.status}`);
    mkdirSync(dirname(target), { recursive: true });
    const hash = createHash("sha256");
    const check = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(response.body as AsyncIterable<Uint8Array>, check, createWriteStream(`${target}.tmp`));
    if (hash.digest("hex") !== file.sha256) throw new Error(`O checksum de ${file.name} não é o esperado.`);
    renameSync(`${target}.tmp`, target);
  }
}
