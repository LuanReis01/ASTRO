import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Job, Outcome } from "../../packages/openclaw-agents/src/box/protocol.ts";
import { runJob } from "../../packages/openclaw-agents/src/box/run.ts";

/** A oficina sem o isolamento do systemd, que só se prova em tests/host/instalacao.sh. Aqui só correm programas dos testes. */
export async function startWorkshop(answer?: (job: Job) => Outcome | undefined) {
  const dir = mkdtempSync(join(tmpdir(), "astro-oficina-"));
  const path = join(dir, "s.sock");
  const jobs: Job[] = [];
  const server = createServer((socket) => {
    let text = "";
    socket.on("error", () => {});
    socket.on("data", async (part) => {
      text += part;
      if (!text.endsWith("\n")) return;
      const job = JSON.parse(text) as Job;
      jobs.push(job);
      const outcome = answer ? answer(job) : await runJob(job, mkdtempSync(join(dir, "p-")));
      if (outcome) socket.end(`${JSON.stringify(outcome)}\n`); else socket.destroy();
    });
  });
  await new Promise<void>((ok) => server.listen(path, ok));
  return { path, jobs, stop: async () => { await new Promise((ok) => server.close(ok)); rmSync(dir, { recursive: true, force: true }); } };
}
