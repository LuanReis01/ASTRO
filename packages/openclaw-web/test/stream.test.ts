import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { fetchStream } from "../app/stream.ts";

const server = createServer((req, res) => {
  if (req.url === "/calado") return;
  res.write("abc");
  if (req.url === "/meio") return;
  setTimeout(() => res.write("def"), 60);
  setTimeout(() => res.end("ghi"), 120);
});
before(() => new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)));
after(() => { server.closeAllConnections(); server.close(); });

async function read(path: string, silentMs: number): Promise<{ text: string; broke: boolean }> {
  let text = "";
  try {
    const stream = await fetchStream(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, new AbortController().signal, silentMs);
    for await (const part of stream) text += Buffer.from(part).toString();
    return { text, broke: false };
  } catch {
    return { text, broke: true };
  }
}

test("um som que chega devagar ouve-se todo, mesmo que demore mais do que o limite de silêncio", async () => {
  assert.deepEqual(await read("/inteiro", 100), { text: "abcdefghi", broke: false });
});

test("se a rede morrer sem fechar a ligação, o som acaba em erro, com o que já chegou", { timeout: 5_000 }, async () => {
  assert.deepEqual(await read("/meio", 100), { text: "abc", broke: true });
  assert.deepEqual(await read("/calado", 100), { text: "", broke: true });
});
