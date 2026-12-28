import { check, takeTask } from "./handoff.ts";

try {
  const task = takeTask();
  if (!task) throw new Error("faltam os dados da tarefa");
  await check(task);
} catch (error) {
  process.stderr.write(`ERRO: ${error instanceof Error ? error.message : String(error)}.\n`);
  process.exitCode = 1;
}
