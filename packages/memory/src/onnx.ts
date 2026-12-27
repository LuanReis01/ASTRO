import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Tokenizer } from "@huggingface/tokenizers";
import { InferenceSession, Tensor } from "onnxruntime-node";

/** Abre um modelo da pasta e devolve como o correr sobre uma sequência de tokens. */
export async function openModel(dir: string, threads: number) {
  const json = (name: string) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const tokenizer = new Tokenizer(json("tokenizer.json"), json("tokenizer_config.json"));
  const session = await InferenceSession.create(join(dir, "model.onnx"), { intraOpNumThreads: threads });

  const run = async (ids: readonly number[]) => {
    const tensor = (value: (id: number) => number) =>
      new Tensor("int64", BigInt64Array.from(ids, (id) => BigInt(value(id))), [1, ids.length]);
    const inputs: Record<string, Tensor> = {
      input_ids: tensor((id) => id),
      attention_mask: tensor(() => 1),
      token_type_ids: tensor(() => 0),
    };
    return session.run(Object.fromEntries(session.inputNames.map((name) => [name, inputs[name]!])));
  };
  return { tokenizer, run };
}
