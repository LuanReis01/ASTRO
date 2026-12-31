import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const SCRIPT = resolve(import.meta.dirname, "../../infra/host/atualizar.sh");

/** Autoriza-se a versão "aaa…" enquanto uma procura, que tem a tranca, ainda pode trocar o pacote. */
async function install(swap: string): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), "astro-atualizar-"));
  try {
    const { stdout } = await promisify(execFile)("bash", ["-c", `
      set -euo pipefail
      DADOS=$1/dados CFG=$1/cfg TRAVAO=$1/travao
      . "$2"
      ATUALIZACOES=$1/pacotes
      mkdir -p "$AVISOS" "$ATUALIZACOES/novo/astro"
      erro() { echo "$*"; exit 0; }
      awk() { echo dono; }
      # Falta aqui o pacote instalado, por isso um pedido aceite fica adiado: diz que versão ia instalar.
      atualizar_contar() { echo "$1 $2, com o pacote $(<"$ATUALIZACOES/novo/astro/VERSAO")"; exit 0; }
      echo aaaaaaaaaaaa >"$ATUALIZACOES/novo/astro/VERSAO"
      echo -n aaaaaaaaaaaa >"$AVISOS/pedido"
      ( exec 8>"$ATUALIZACOES/tranca"; flock 8; touch "$1/presa"; sleep 1; ${swap} ) &
      until [[ -e $1/presa ]]; do sleep 0.05; done
      atualizar_instalar`, "bash", folder, SCRIPT]);
    return stdout;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("uma procura a meio não troca a versão que o dono autorizou", async () => {
  assert.equal((await install("true")).trim(), "adiada aaaaaaaaaaaa, com o pacote aaaaaaaaaaaa", "sem troca, o pedido vale");
  assert.match(await install('echo bbbbbbbbbbbb >"$ATUALIZACOES/novo/astro/VERSAO"'), /não corresponde à versão pronta/);
});
