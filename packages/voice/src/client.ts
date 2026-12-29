import { request, type IncomingMessage } from "node:http";

/** Faz um pedido ao serviço de voz através do socket local. A resposta vem a chegar. */
export function open(socketPath: string, path: string, body?: Uint8Array, signal?: AbortSignal): Promise<IncomingMessage> {
  return new Promise((ok, fail) => {
    const req = request({ socketPath, path, method: body ? "POST" : "GET", signal }, (res) => {
      if (res.statusCode === 200) return ok(res);
      read(res).then((answer) => fail(new Error(answer.toString("utf8") || `HTTP ${res.statusCode}`)), fail);
    });
    req.on("error", (error) => fail(new Error(`O serviço de voz não responde (${error.message}).`)));
    req.end(body);
  });
}

async function read(res: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of res) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** O mesmo, com a resposta inteira. */
export const ask = async (socketPath: string, path: string, body?: Uint8Array, signal?: AbortSignal): Promise<Buffer> => read(await open(socketPath, path, body, signal));
