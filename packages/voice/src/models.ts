import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

interface ModelFile {
  readonly name: string;
  readonly url: string;
  readonly sha256: string;
  /** Um .whl, o zip em que o Python distribui programas, para abrir no sítio onde fica. */
  readonly unpack?: boolean;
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

/** Distinguir vozes: CAM++ do 3D-Speaker, Apache 2.0. */
export const SPEAKER: ModelFile = {
  name: "pessoas/campplus.onnx",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
  sha256: "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
};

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
  engine: "piper" as const,
  model,
  files: [...PRONUNCIATION, ...files(id, from, { [model]: modelSum, "tokens.txt": tokensSum })],
});

const PIPER_TOKENS = "e8a50ae0c75612d18cfcf3f90800dca79f961e3ed97f9574f3535194469187fd";

/** O Python do Ubuntu 24.04, que já vem na VM. Os programas abaixo são para esta versão. */
export const PYTHON = "/usr/bin/python3.12";
/** A parte nativa do Pokka (Apache 2.0) e o NumPy (BSD), de que ela precisa. */
const POKKA_PROGRAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  arm64: {
    "95/dd/16cee8eb51dbdacf246478e84c2883244ee82422133a6962590da49b2e1a/pokka_tts-1.2.0-cp312-abi3-manylinux_2_28_aarch64.whl": "7db51efae13a6561fafa857de37e75f7ff02a1c2bfb63f242b9d51a61987ff55",
    "ef/27/e1f5d144ab54eac34875e79037011d511ac57b21b220063310cb96c80fbc/numpy-2.4.0-cp312-cp312-manylinux_2_27_aarch64.manylinux_2_28_aarch64.whl": "35ddc8f4914466e6fc954c76527aa91aa763682a4f6d73249ef20b418fe6effb",
  },
  x64: {
    "f7/f1/c11da3e235ab530cdd43ab5b2cf1409b04c921786b35558e229ed24e1936/pokka_tts-1.2.0-cp312-abi3-manylinux_2_28_x86_64.whl": "0c4c1f71e4b504ef97b5a3ea2bf01646a74ef9047d167cb511fff72fd0e43367",
    "67/64/4cb909dd5ab09a9a5d086eff9586e69e827b88a5585517386879474f4cf7/numpy-2.4.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl": "dc578891de1db95b2a35001b695451767b580bb45753717498213c5ff3c41d63",
  },
};
const pokkaPrograms = (dir: string): ModelFile[] =>
  Object.entries(POKKA_PROGRAMS[process.arch] ?? {}).map(([path, sha256]) => ({
    name: `${dir}/${basename(path)}`, url: `https://files.pythonhosted.org/packages/${path}`, sha256, unpack: true,
  }));

/** Vozes em português do Brasil. A dii tem licença só para uso não comercial. */
export const VOICES = {
  // Voz original, criada para o ASTRO a partir de uma descrição. Não imita nenhuma pessoa.
  // Dita pelo Pokka Mini (Apache 2.0). Ver docs/adr/0066-voz-mais-humana.md.
  astro: {
    engine: "pokka" as const,
    files: [
      ...files("pokka", "bgub/pokka/resolve/1d01f1defb43f71f35869675f0dd00be3a366ed1/pokka-mini-q8", {
        "config.json": "315296e750449ce832c087687698a7d61ffd7b29407d9e45d9b91c1812931cdf",
        "frontend-pin.json": "a3079a793bba5eaf3c02d3e2b0283503d0d7a0dc83861bd37286e7e7d1cd40b1",
        "tokenizer-v5.json": "631b948cc618319785a833f1d210b2d4c4278e7a2690cc0d559578e771036b46",
        "model.safetensors": "67bc4bab4f51d418e4252bb4cdacfe4f68e52df6de38977519cc12731d7d869c",
      }),
      ...pokkaPrograms("pokka/programas"),
    ],
  },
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
export const DEFAULT_VOICE: VoiceId = "astro";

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

async function unpack(file: ModelFile, target: string): Promise<void> {
  if (file.unpack) await promisify(execFile)(PYTHON, ["-I", "-m", "zipfile", "-e", target, dirname(target)]);
}

/** Descarrega o que faltar e só deixa no lugar ficheiros com o conteúdo esperado. */
export async function download(
  dir: string,
  wanted: readonly ModelFile[],
  get: (url: string) => Promise<Response> = fetch,
): Promise<void> {
  for (const file of wanted) {
    const target = join(dir, file.name);
    if (existsSync(target) && (await sha256(target)) === file.sha256) {
      await unpack(file, target);
      continue;
    }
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
    await unpack(file, target);
  }
}
