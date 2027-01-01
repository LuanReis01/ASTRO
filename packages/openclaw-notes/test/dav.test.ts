import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createClient, type FileStat, type WebDAVClient } from "webdav";
import { startTailscale } from "../../../tests/integration/web/serve.ts";
import { createDav } from "../src/dav.ts";
import { Keys } from "../src/keys.ts";
import { setupLink } from "../src/methods.ts";
import { Vault } from "../src/vault.ts";

const dir = mkdtempSync(join(tmpdir(), "astro-dav-"));
const OWNER = { "x-forwarded-for": "100.64.0.2", "tailscale-user-login": "dono@example.com" };
let tailscale: Awaited<ReturnType<typeof startTailscale>>;
let server: Server;
let address: string;
let vault: Vault;
let keys: Keys;
let pc: { id: string; password: string };
let client: WebDAVClient;

before(async () => {
  tailscale = await startTailscale({ "100.64.0.1": { login: "dono@example.com" }, "100.64.0.2": { login: "dono@example.com" }, "100.64.0.3": { login: "outra@example.com" } });
  [vault, keys] = [new Vault(dir), new Keys(dir)];
  pc = keys.add("PC")!;
  const dav = createDav(vault, keys, { path: "/astro/cofre", socket: tailscale.socket, warn: (text) => { throw new Error(text); } });
  server = createServer((req, res) => void dav(req, res));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/astro/cofre`;
  client = createClient(address, { username: pc.id, password: pc.password, headers: OWNER });
});
after(async () => { server.closeAllConnections(); server.close(); await tailscale.stop(); rmSync(dir, { recursive: true, force: true }); });

const basic = () => `Basic ${Buffer.from(`${pc.id}:${pc.password}`).toString("base64")}`;
/** Sem a limpeza que o fetch faz ao caminho. */
const raw = (method: string, path: string, headers: Record<string, string> = { ...OWNER, authorization: basic() }, body = "") => new Promise<number>((ok, fail) => {
  const { hostname, port } = new URL(address);
  request({ hostname, port, method, path: `/astro/cofre${path}`, headers }, (res) => { res.resume(); ok(res.statusCode!); }).on("error", fail).end(body);
});

test("faz tudo o que o plugin do Obsidian pede, com acentos e sinais nos nomes", async () => {
  assert.equal(await client.exists("/ASTRO/"), true);
  assert.deepEqual((await client.getDAVCompliance("/ASTRO/")).compliance, ["1"]);
  await client.createDirectory("/ASTRO/Ações & ideias");
  const text = "Olá, 100% às 10h — «sim»\n";
  for (const name of ["Ações & ideias/Conta #1 (50%).md", "a+b é ção.md", "Nota's \"x\" <y>.md"]) {
    await client.putFileContents(`/ASTRO/${name}`, text, { overwrite: true });
    const stat = await client.stat(`/ASTRO/${name}`) as FileStat;
    assert.equal(stat.filename, `/ASTRO/${name}`);
    assert.equal(stat.size, Buffer.byteLength(text));
    assert.ok(Date.parse(stat.lastmod) > 0);
    assert.equal(String(await client.getFileContents(`/ASTRO/${name}`)), text);
  }
  const top = await client.getDirectoryContents("/ASTRO") as FileStat[];
  assert.deepEqual(top.map(({ filename, type }) => [filename, type]).sort(), [["/ASTRO/Ações & ideias", "directory"], ["/ASTRO/Nota's \"x\" <y>.md", "file"], ["/ASTRO/a+b é ção.md", "file"]]);
  assert.equal(await vault.text("a+b é ção.md"), text);
  await client.deleteFile("/ASTRO/a+b é ção.md");
  assert.equal(await client.exists("/ASTRO/a+b é ção.md"), false);
  await client.deleteFile("/ASTRO/Ações & ideias/");
  assert.deepEqual((await vault.removed()).map(({ path }) => path).sort(), ["Ações & ideias/Conta #1 (50%).md", "a+b é ção.md"]);
});

test("só entra o dono, pela rede privada, com a senha do aparelho", async () => {
  const auth = { authorization: basic() };
  assert.equal(await raw("PROPFIND", "/ASTRO/"), 207);
  assert.equal(await raw("PROPFIND", "/ASTRO/", OWNER), 401);
  assert.equal(await raw("PROPFIND", "/ASTRO/", auth), 403, "sem o Tailscale");
  assert.equal(await raw("PROPFIND", "/ASTRO/", { ...auth, "x-forwarded-for": "100.64.0.3", "tailscale-user-login": "outra@example.com" }), 403);
  assert.equal(await raw("PROPFIND", "/ASTRO/", { ...auth, "x-forwarded-for": "100.64.0.3", "tailscale-user-login": "dono@example.com" }), 403);
  assert.equal(await raw("PROPFIND", "/ASTRO/", { ...auth, ...OWNER, "tailscale-funnel-request": "?1" }), 403);
  assert.equal(await raw("PROPFIND", "/ASTRO/", { ...auth, ...OWNER, origin: "https://mau.exemplo" }), 403);
  assert.equal(await raw("PROPFIND", "/ASTRO/", { ...auth, ...OWNER, origin: "app://obsidian.md" }), 207);
  const other = keys.add("iPhone")!;
  const phone = { ...OWNER, authorization: `Basic ${Buffer.from(`${other.id}:${other.password}`).toString("base64")}` };
  assert.equal(await raw("PROPFIND", "/ASTRO/", phone), 207);
  keys.remove(other.id);
  assert.equal(await raw("PROPFIND", "/ASTRO/", phone), 401);
  assert.doesNotMatch(readFileSync(join(dir, "aparelhos.json"), "utf8"), new RegExp(pc.password));
});

test("não sai do cofre, não aceita pastas escondidas nem apaga o cofre inteiro", async () => {
  await client.putFileContents("/ASTRO/fica.md", "x");
  for (const path of ["/ASTRO/../estado.json", "/ASTRO/%2e%2e/estado.json", "/ASTRO/..%2festado.json", "/ASTRO/%2e%2e%2f%2e%2e%2fetc%2fpasswd", "/ASTRO/.obsidian/app.json", "/ASTRO/a%5cb.md", "/ASTRO/a%00.md", "/ASTRO/a%0ab.md", "/ASTRO/%ff.md", "/outra/x.md", "/"]) {
    assert.equal(await raw("GET", path), 404, path);
    assert.equal(await raw("PUT", path, undefined, "x"), 403, path);
    assert.equal(await raw("DELETE", path), 403, path);
  }
  assert.equal(await raw("DELETE", "/ASTRO/"), 403);
  assert.equal(await raw("PROPFIND", "/ASTRO/", { ...OWNER, authorization: basic(), depth: "infinity" }), 403);
  assert.equal(await raw("PROPPATCH", "/ASTRO/fica.md"), 405);
  assert.equal(await raw("PUT", "/ASTRO/grande.bin", { ...OWNER, authorization: basic(), "content-length": String(30 * 1024 * 1024) }).catch(() => 507), 507);
  assert.equal(await vault.text("fica.md"), "x");
});

test("a ligação traz o que o plugin precisa, e o endereço não fica por codificar", () => {
  const url = new URL(setupLink("https://astro.exemplo.ts.net/astro/cofre", "abc", "s&nha=1"));
  assert.equal(url.protocol, "obsidian:");
  assert.equal(url.searchParams.get("func"), "settings");
  assert.equal(url.searchParams.get("vault"), "ASTRO");
  const settings = JSON.parse(url.searchParams.get("data")!);
  assert.deepEqual(settings.webdav, { address: "https://astro.exemplo.ts.net/astro/cofre", username: "abc", password: "s&nha=1", authType: "basic", manualRecursive: true, depth: "manual_1", remoteBaseDir: "ASTRO" });
  assert.equal(settings.syncConfigDir, false);
});

test("muitas senhas erradas esperam um minuto", async () => {
  const wrong = { ...OWNER, authorization: `Basic ${Buffer.from(`${pc.id}:errada`).toString("base64")}` };
  const all = [];
  for (let i = 0; i < 22; i++) all.push(await raw("PROPFIND", "/ASTRO/", wrong));
  assert.equal(all.at(-1), 429);
});
