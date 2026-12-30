import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { startWorkshop } from "../../../tests/integration/workshop.ts";
import type { Job } from "../src/box/protocol.ts";
import { openings, runJob, valid } from "../src/box/run.ts";
import { textFiles, told, workshopAt } from "../src/workshop.ts";

const root = mkdtempSync(join(tmpdir(), "astro-caixa-"));
after(() => rmSync(root, { recursive: true }));
const run = async (job: Omit<Job, "language"> & { language?: Job["language"] }, timeMs?: number) => {
  const outcome = await runJob({ language: "python", ...job }, mkdtempSync(join(root, "p-")), timeMs ? { timeMs } : {});
  assert.ok(outcome.ran);
  return outcome;
};

describe("executar um programa", () => {
  test("lê a entrada e os ficheiros, e devolve o que escreve", async () => {
    const python = await run({ code: "import sys\nprint(sys.stdin.read(), open('documento1.txt', encoding='utf-8').read())", input: "olá", files: [{ name: "documento1.txt", text: "água" }] });
    assert.deepEqual(python, { ran: true, ok: true, output: "olá água\n", errors: "" });
    assert.equal((await run({ language: "javascript", code: "console.log(require('fs').readFileSync(0, 'utf8') * 2)", input: "21" })).output, "42\n");
  });

  test("um erro volta com a linha, sem a pasta da máquina", async () => {
    const { ok, output, errors } = await run({ code: "print(1)\n1/0" });
    assert.deepEqual([ok, output], [false, "1\n"]);
    assert.match(errors, /"\.\/programa\.py", line 2[\s\S]*ZeroDivisionError/);
  });

  test("para o que não acaba, o que não se cala e os filhos que ficam", async () => {
    assert.equal((await run({ code: "while True: pass" }, 400)).ended, "time");
    const loud = await run({ code: "while True: print('x' * 1000)" });
    assert.equal(loud.ended, "output");
    assert.ok(loud.output.length < 21_000 && loud.output.includes("letras a mais"));
    const start = Date.now();
    assert.equal((await run({ code: "import subprocess\nsubprocess.Popen(['sleep', '20'])\nprint('feito')" })).output, "feito\n");
    assert.ok(Date.now() - start < 5000);
  });

  test("não herda nada do ASTRO, nem aceita um nome de ficheiro com pasta", async () => {
    process.env["SEGREDO"] = "x";
    assert.doesNotMatch((await run({ code: "import os\nprint(dict(os.environ))" })).output, /SEGREDO/);
    assert.equal(valid({ language: "python", code: "", files: [{ name: "../x", text: "" }] }), false);
    assert.equal(valid({ language: "bash", code: "" }), false);
    assert.equal(valid({ language: "python", code: "" }), true);
  });

  test("fora da oficina, recusa-se a trabalhar", () => assert.ok(openings()));
});

describe("falar com a oficina", () => {
  const job: Job = { language: "python", code: "print(6 * 7)" };
  test("recebe o resultado", async () => {
    const shop = await startWorkshop();
    try { assert.deepEqual(told(await workshopAt(shop.path, () => {})(job)), { ok: true, output: "42\n" }); } finally { await shop.stop(); }
  });

  test("diz porque não correu, sem fingir um resultado", async () => {
    await assert.rejects(workshopAt(join(root, "nada.sock"), () => {})(job), /não está disponível.*Nada foi executado/);
    const busy = await startWorkshop(() => undefined);
    try { await assert.rejects(workshopAt(busy.path, () => {})(job), /ocupada/); } finally { await busy.stop(); }
    const said: string[] = [];
    const open = await startWorkshop(() => ({ ran: false, reason: "tem rede" }));
    try { await assert.rejects(workshopAt(open.path, (line) => said.push(line))(job), /por segurança/); } finally { await open.stop(); }
    assert.deepEqual(said, ["oficina: tem rede"]);
    const slow = await startWorkshop();
    try { await assert.rejects(workshopAt(slow.path, () => {})({ ...job, code: "import time\ntime.sleep(3)" }, AbortSignal.timeout(200)), /interrompido/); } finally { await slow.stop(); }
  });
});

test("os documentos chegam inteiros ao programa, mesmo por partes, e só os desta conversa", async () => {
  const read = async (id: string, from: number) => (id === "a" ? {
    name: "x", unit: "parte" as const, pages: 3, from, to: from === 1 ? 2 : 3,
    parts: [{ type: "text" as const, text: `parte ${from}` }, { type: "image" as const, data: "", mimeType: "image/png" }],
  } : undefined);
  assert.deepEqual(await textFiles(["a"], read), [{ name: "documento1.txt", text: "parte 1\nparte 3" }]);
  await assert.rejects(textFiles(["a", "b"], read), /não é desta conversa/);
});
