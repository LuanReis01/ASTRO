// Faz de GitHub, com o que está numa pasta. Uso: node github-falso.mjs PORTA CODIGO PASTA
// corridas.json são as corridas do workflow, e pacote.zip o que a última deixou. A soma vem de soma.txt.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";

const [port, token, folder] = process.argv.slice(2);
const base = "/repos/LuanReis01/ASTRO/actions/";
createServer((req, res) => {
  const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const { pathname, searchParams } = new URL(req.url, "http://x");
  // O ficheiro vem de outro endereço, onde o código não deve chegar.
  if (pathname === "/ficheiro") return req.headers.authorization ? reply(400, {}) : res.end(readFileSync(`${folder}/pacote.zip`));
  if (req.headers.authorization !== `Bearer ${token}`) return reply(401, { message: "Bad credentials" });
  if (pathname === `${base}workflows/instalador.yml/runs` && searchParams.get("branch") === "main" && searchParams.get("status") === "success") return reply(200, { workflow_runs: JSON.parse(readFileSync(`${folder}/corridas.json`, "utf8")) });
  if (/\/runs\/\d+\/artifacts$/.test(pathname)) {
    const zip = readFileSync(`${folder}/pacote.zip`);
    const digest = (() => { try { return readFileSync(`${folder}/soma.txt`, "utf8").trim(); } catch { return `sha256:${createHash("sha256").update(zip).digest("hex")}`; } })();
    return reply(200, { artifacts: [{ id: 1, name: "migracao", expired: false, digest, size_in_bytes: 1 }, { id: 7, name: "astro-instalador", expired: false, digest, size_in_bytes: statSync(`${folder}/pacote.zip`).size }] });
  }
  if (pathname === `${base}artifacts/7/zip`) { res.writeHead(302, { location: `http://localhost:${port}/ficheiro` }); return res.end(); }
  reply(404, {});
}).listen(Number(port), "127.0.0.1");
