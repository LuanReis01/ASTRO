import { request } from "node:http";

/** Faz um pedido ao serviço de voz através do socket local. */
export function ask(socketPath: string, path: string, body?: Uint8Array): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const req = request({ socketPath, path, method: body ? "POST" : "GET" }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", fail);
      res.on("end", () => {
        const answer = Buffer.concat(chunks);
        if (res.statusCode === 200) ok(answer);
        else fail(new Error(answer.toString("utf8") || `HTTP ${res.statusCode}`));
      });
    });
    req.on("error", (error) => fail(new Error(`O serviço de voz não responde (${error.message}).`)));
    req.end(body);
  });
}
