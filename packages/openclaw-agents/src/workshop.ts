import { connect } from "node:net";
import type { Reading } from "@astro/openclaw-documents/bridge";
import { MOST_ANSWER, MOST_REQUEST, type Job, type Outcome } from "./box/protocol.ts";

/** Mais do que o programa e a oficina podem demorar. */
const WAIT_MS = 50_000;
const MOST_TEXT = 3_000_000;
export type Workshop = (job: Job, signal?: AbortSignal) => Promise<Extract<Outcome, { ran: true }>>;

/** Entrega um programa à oficina, que o executa isolado. O Gateway nunca o corre. */
export const workshopAt = (path: string, warn: (message: string) => void): Workshop => (job, signal) => new Promise((ok, fail) => {
  const request = `${JSON.stringify(job)}\n`;
  if (Buffer.byteLength(request) > MOST_REQUEST) return fail(new Error("O programa e os documentos juntos são grandes demais."));
  const socket = connect(path);
  const parts: Buffer[] = [];
  let size = 0;
  let connected = false;
  const stop = AbortSignal.any([AbortSignal.timeout(WAIT_MS), ...(signal ? [signal] : [])]);
  const abort = () => socket.destroy(new Error("interrompido"));
  stop.addEventListener("abort", abort, { once: true });
  const end = (settle: () => void) => { stop.removeEventListener("abort", abort); socket.destroy(); settle(); };
  const broken = () => end(() => {
    if (signal?.aborted) return fail(new Error("O pedido foi interrompido."));
    if (stop.aborted) return fail(new Error("O programa demorou demais e foi parado."));
    // Sem resposta nenhuma, ou há dois programas a correr ou o serviço não está de pé.
    fail(new Error(connected ? "A oficina está ocupada com outros programas. Tente daqui a pouco." : "A oficina, onde os programas correm isolados, não está disponível na VM. Nada foi executado."));
  });
  socket.on("connect", () => { connected = true; socket.write(request); });
  socket.on("data", (part: Buffer) => {
    parts.push(part);
    if ((size += part.length) > MOST_ANSWER) end(() => fail(new Error("O programa respondeu com texto a mais.")));
  });
  socket.on("error", () => { if (size === 0) broken(); });
  socket.on("close", () => {
    let outcome: Outcome | undefined;
    try { outcome = JSON.parse(Buffer.concat(parts).toString("utf8")) as Outcome; } catch { /* veio a meio */ }
    if (!outcome) return broken();
    if (outcome.ran) return end(() => ok(outcome));
    warn(`oficina: ${outcome.reason}`);
    end(() => fail(new Error("A oficina recusou o programa por segurança. Nada foi executado.")));
  });
  if (stop.aborted) abort();
});

const WHY = {
  time: "Passou dos 30 segundos e foi parado.",
  memory: "Ficou sem memória (512 MB) e foi parado.",
  output: "Escreveu texto sem parar e foi parado.",
} as const;

/** O que o modelo lê de uma execução. */
export const told = ({ ok, output, errors, ended }: Extract<Outcome, { ran: true }>) => ({
  ok, output, ...(errors && { errors }), ...(ended && { stopped: WHY[ended] }), ...(ok && !output && { note: "O programa correu mas não escreveu nada." }),
});

export type ReadDocument = (id: string, from: number) => Promise<Reading | undefined>;
export interface TextFile { readonly name: string; readonly text: string }

/** O texto inteiro de cada documento, para o programa o ler como um ficheiro. As imagens ficam de fora. */
export async function textFiles(ids: readonly string[], read: ReadDocument): Promise<TextFile[]> {
  const files: TextFile[] = [];
  let left = MOST_TEXT;
  for (const [i, id] of ids.entries()) {
    const texts: string[] = [];
    for (let from = 1, pages = 1; from <= pages;) {
      const part = await read(id, from);
      if (!part) throw new Error("Um destes documentos não é desta conversa ou já foi apagado. Peça ao usuário para enviar outra vez.");
      texts.push(...part.parts.flatMap((one) => (one.type === "text" ? [one.text] : [])));
      left -= part.parts.reduce((sum, one) => sum + (one.type === "text" ? one.text.length : 0), 0);
      if (left < 0) throw new Error("Os documentos são grandes demais para um programa.");
      [pages, from] = [part.pages, Math.max(part.to, from) + 1];
    }
    files.push({ name: `documento${i + 1}.txt`, text: texts.join("\n") });
  }
  return files;
}
