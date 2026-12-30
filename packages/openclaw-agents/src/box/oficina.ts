/**
 * A oficina: executa um só programa e acaba. O systemd arranca uma nova para cada pedido, sem rede e
 * sem ver o disco da VM (infra/host/systemd/astro-oficina@.service). O pedido entra e sai pela ligação.
 */
import { MOST_REQUEST, type Outcome } from "./protocol.ts";
import { openings, runJob, valid } from "./run.ts";

async function line(): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin as AsyncIterable<Buffer>) {
    if ((size += part.length) > MOST_REQUEST) throw new Error("pedido grande demais");
    const end = part.indexOf(10);
    parts.push(end < 0 ? part : part.subarray(0, end));
    if (end >= 0) return Buffer.concat(parts).toString("utf8");
  }
  throw new Error("pedido incompleto");
}

async function work(): Promise<Outcome> {
  // Lê-se primeiro o pedido inteiro: fechar a ligação com dados por ler fazia perder a resposta.
  const job: unknown = JSON.parse(await line());
  const open = openings();
  if (open) return { ran: false, reason: `a oficina não está isolada: ${open}` };
  return valid(job) ? runJob(job, process.cwd()) : { ran: false, reason: "pedido inválido" };
}

const outcome = await work().catch((error: unknown): Outcome => ({ ran: false, reason: error instanceof Error ? error.message : String(error) }));
process.stdout.write(`${JSON.stringify(outcome)}\n`, () => process.exit(0));
