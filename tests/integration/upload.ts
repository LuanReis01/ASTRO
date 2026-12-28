import type { Gateway } from "./gateway.ts";
import type { Paired } from "./paired.ts";

export interface Uploaded { readonly id: string; readonly name: string; readonly kind: string; readonly pages: number }

/** Envia um ficheiro como a página faz: pede um endereço e entrega-o por HTTP. */
export async function upload(gw: Gateway, app: Paired, name: string, bytes: Buffer): Promise<{ status: number; body: Uploaded & { reason?: string } }> {
  const { ticket } = await app.request("astro.documents.upload", { name }) as { ticket: string };
  const res = await fetch(`http://127.0.0.1:${gw.port}/astro/arquivo/${ticket}`, { method: "POST", body: new Uint8Array(bytes) });
  return { status: res.status, body: await res.json() as Uploaded };
}
