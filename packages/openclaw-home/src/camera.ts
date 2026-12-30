import type { Send } from "./connection.ts";
import { readHome } from "./home.ts";

export interface Picture {
  readonly type: string;
  /** Em base64. */
  readonly data: string;
}

/** O Home Assistant desiste aos 10 segundos. */
const TIMEOUT_MS = 15_000;
/** Uma imagem de 1080p tem umas centenas de KB. */
const MOST_BYTES = 4_000_000;

/**
 * A imagem de agora de uma câmera. Fica só na resposta: não se guarda, não passa pelo modelo nem sai da VM
 * para mais lado nenhum que a página do dono. Só se pede uma câmera que a casa conhece.
 */
export async function takePicture(url: string, token: string, send: Send, id: string): Promise<Picture> {
  const camera = (await readHome(send)).cameras.find((one) => one.id === id);
  if (!camera) throw new Error("Não há nenhuma câmera com esse id.");
  const answer = await fetch(`${url}/api/camera_proxy/${encodeURIComponent(camera.id)}`, {
    headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const type = answer.headers.get("content-type") ?? "";
  if (!answer.ok || !type.startsWith("image/")) throw new Error(`A câmera não deu imagem (${answer.status}).`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  if (!bytes.length || bytes.length > MOST_BYTES) throw new Error(`A imagem da câmera tem um tamanho estranho: ${bytes.length} bytes.`);
  return { type, data: bytes.toString("base64") };
}
