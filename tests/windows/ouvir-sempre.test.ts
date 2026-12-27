import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, test } from "node:test";

const SCRIPT = resolve(import.meta.dirname, "../../infra/windows/ouvir-sempre.ps1");
const ADDRESS = "https://astro.exemplo.ts.net/astro/";
const powershell = (...args: string[]) =>
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], { encoding: "utf8", stdio: "pipe" });

/** Só corre no Windows, com o PowerShell que vem com ele. */
describe("abrir o ASTRO com o Windows", { skip: process.platform !== "win32" }, () => {
  const folder = mkdtempSync(join(tmpdir(), "astro arranque "));
  const link = join(folder, "ASTRO.lnk");
  after(() => rmSync(folder, { recursive: true, force: true }));
  const run = (...args: string[]) => powershell("-File", SCRIPT, "-Pasta", folder, ...args);

  test("cria um atalho minimizado para um navegador que existe", () => {
    run("-Endereco", ADDRESS, "-NaoAbrir");
    const [target, args, style] = powershell("-Command",
      `$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${link}'); $l.TargetPath; $l.Arguments; $l.WindowStyle`).trim().split(/\r?\n/);
    assert.ok(existsSync(target!), target);
    assert.ok(args!.startsWith(`--app=${ADDRESS} --user-data-dir="`), args);
    assert.match(args!, /--autoplay-policy=no-user-gesture-required/);
    assert.equal(style, "7");
  });
  test("recusa um endereço que não é o do ASTRO", () => {
    for (const bad of ["http://astro.exemplo.ts.net/astro/", "https://astro.exemplo.ts.net/", "calc.exe", "https://a.net/astro/ --load-extension=x"]) {
      assert.throws(() => run("-Endereco", bad, "-NaoAbrir"), bad);
    }
  });
  test("remove o atalho, e remover outra vez não falha", () => {
    run("-Remover");
    assert.equal(existsSync(link), false);
    run("-Remover");
  });
});
