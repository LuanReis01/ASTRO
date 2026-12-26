// Corre o script e o OCI CLI verdadeiros contra uma API da Oracle simulada em localhost.
// Precisa de `oci` e de `powershell` (Windows) ou `pwsh` no PATH.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const TENANCY = "ocid1.tenancy.oc1..teste";
const SCRIPT = join(import.meta.dirname, "../../infra/oci/criar-vm.ps1");
const windows = process.platform === "win32";

type Reply = { status: number; body: unknown; createVm?: boolean; hidden?: boolean };
const noCapacity: Reply = { status: 500, body: { code: "InternalError", message: "Out of host capacity." } };
const created: Reply = { status: 200, body: null, createVm: true };
const error = (status: number, code: string, message = "x"): Reply => ({ status, body: { code, message } });

interface Options {
  launches?: Reply[];
  lists?: Reply[];
  instances?: object[];
  homeRegion?: string;
  profile?: boolean;
}

async function run(options: Options) {
  const home = mkdtempSync(join(tmpdir(), "astro vm "));
  const instances: object[] = [...(options.instances ?? [])];
  const launches: any[] = [];
  const replies = [...(options.launches ?? [])];
  const lists = [...(options.lists ?? [])];
  const vm = { id: "ocid1.instance.oc1..nova", displayName: "astro", shape: "VM.Standard.A1.Flex", lifecycleState: "RUNNING", compartmentId: TENANCY };

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "opc-request-id": "teste" });
      res.end(JSON.stringify(body));
    };
    if (path.endsWith("/regionSubscriptions")) {
      const name = options.homeRegion ?? "eu-frankfurt-1";
      return send(200, [{ regionKey: "FRA", regionName: name, status: "READY", isHomeRegion: true }]);
    }
    if (path.includes("/availabilityDomains")) return send(200, [1, 2, 3].map((n) => ({ name: `abcd:EU-FRANKFURT-1-AD-${n}`, id: `ad${n}`, compartmentId: TENANCY })));
    if (path.endsWith("/vcns")) return send(200, [{ id: "ocid1.vcn.oc1..a", displayName: "astro-vcn", lifecycleState: "AVAILABLE" }]);
    if (path.endsWith("/subnets")) return send(200, [{ id: "ocid1.subnet.oc1..a", displayName: "public subnet-astro-vcn", prohibitPublicIpOnVnic: false, lifecycleState: "AVAILABLE" }]);
    if (path.endsWith("/images")) return send(200, [{ id: "ocid1.image.oc1..arm", displayName: "Canonical-Ubuntu-24.04-aarch64-2026.11.30-0" }]);
    if (path.endsWith("/vnicAttachments")) return send(200, [{ id: "va", vnicId: "ocid1.vnic.oc1..a", lifecycleState: "ATTACHED", instanceId: vm.id }]);
    if (path.includes("/vnics/")) return send(200, { id: "ocid1.vnic.oc1..a", publicIp: "203.0.113.7", lifecycleState: "AVAILABLE" });
    if (path.endsWith("/instances") && req.method === "GET") {
      const forced = lists.shift();
      return forced ? send(forced.status, forced.body) : send(200, instances);
    }
    if (path.endsWith("/instances") && req.method === "POST") {
      launches.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      const reply = replies.shift() ?? error(400, "FimDoTeste");
      if (reply.createVm && !reply.hidden) instances.push(vm);
      return send(reply.status, reply.body ?? vm);
    }
    if (path.includes("/instances/")) return send(200, vm);
    send(404, { code: "NotFound", message: path });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

  try {
    mkdirSync(join(home, ".oci"));
    mkdirSync(join(home, ".ssh"));
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const keyFile = join(home, ".oci", "k.pem");
    writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    const section = options.profile === false ? "OUTRO" : "ASTRO";
    writeFileSync(
      join(home, ".oci", "config"),
      `[${section}]\nuser=ocid1.user.oc1..teste\nfingerprint=${Array(16).fill("aa").join(":")}\nkey_file=${keyFile}\ntenancy=${TENANCY}\nregion=eu-frankfurt-1\n`,
      { mode: 0o600 },
    );
    writeFileSync(join(home, ".ssh", "astro_oci.pub"), "ssh-ed25519 AAAAC3Nza astro-oci\n");

    // Regista as esperas pedidas em vez de esperar.
    const sleeps = join(home, "esperas.txt");
    const wrapper = join(home, "teste.ps1");
    writeFileSync(wrapper, `function global:Start-Sleep([int]$Seconds) { Add-Content -LiteralPath '${sleeps}' -Value $Seconds }\n& '${SCRIPT}'\nexit $LASTEXITCODE\n`);

    const port = (server.address() as AddressInfo).port;
    const child = spawn(windows ? "powershell" : "pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", wrapper], {
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        OCI_CLI_ENDPOINT: `http://127.0.0.1:${port}`,
        OCI_CLI_SUPPRESS_FILE_PERMISSIONS_WARNING: "True",
        NO_PROXY: "127.0.0.1",
        no_proxy: "127.0.0.1",
      },
    });
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    const code = await new Promise<number | null>((done) => child.on("close", done));
    let waits: number[] = [];
    try { waits = readFileSync(sleeps, "utf8").trim().split(/\r?\n/).map(Number); } catch { /* sem esperas */ }
    let log = "";
    try { log = readFileSync(join(home, "astro-criar-vm.log"), "utf8"); } catch { /* sem registo */ }
    return { code, output, log, launches, waits };
  } finally {
    server.close();
    rmSync(home, { recursive: true, force: true });
  }
}

test("sem vaga: alterna as zonas, cria uma única VM gratuita e para", async () => {
  const r = await run({ launches: [noCapacity, noCapacity, noCapacity, created] });
  assert.equal(r.code, 0, r.output);
  assert.deepEqual(r.launches.map((l) => l.availabilityDomain.slice(-4)), ["AD-1", "AD-2", "AD-3", "AD-1"]);
  const vm = r.launches[3];
  assert.equal(vm.shape, "VM.Standard.A1.Flex");
  assert.deepEqual([vm.shapeConfig.ocpus, vm.shapeConfig.memoryInGBs], [2, 12]);
  assert.equal(vm.sourceDetails.bootVolumeSizeInGBs, 50);
  assert.equal(vm.sourceDetails.imageId, "ocid1.image.oc1..arm");
  assert.equal(vm.createVnicDetails.assignPublicIp, true);
  assert.equal(vm.createVnicDetails.subnetId, "ocid1.subnet.oc1..a");
  assert.match(vm.metadata.ssh_authorized_keys, /^ssh-ed25519 /);
  for (const wait of r.waits.slice(0, 3)) assert.ok(wait >= 180 && wait <= 210, String(wait));
  assert.match(r.log, /203\.0\.113\.7/);
  assert.match(r.log, /Próxima tentativa às/);
});

test("VM já existente: não tenta criar outra", async () => {
  const r = await run({ instances: [{ id: "ocid1.instance.oc1..velha", displayName: "outra", shape: "VM.Standard.A1.Flex", lifecycleState: "STOPPED" }] });
  assert.equal(r.code, 0, r.output);
  assert.equal(r.launches.length, 0);
});

test("resposta de erro mas VM criada: encontra-a e não cria a segunda", async () => {
  const r = await run({ launches: [{ ...error(503, "ServiceUnavailable"), createVm: true }] });
  assert.equal(r.code, 0, r.output);
  assert.equal(r.launches.length, 1);
});

test("VM aceite que ainda não aparece na lista: não cria a segunda", async () => {
  const r = await run({ launches: [{ ...created, hidden: true }, created] });
  assert.equal(r.code, 0, r.output);
  assert.equal(r.launches.length, 1);
});

test("falha a listar: não cria às cegas", async () => {
  const r = await run({ lists: [error(503, "ServiceUnavailable")], instances: [{ id: "i", displayName: "astro", shape: "VM.Standard.A1.Flex", lifecycleState: "RUNNING" }] });
  assert.equal(r.code, 0, r.output);
  assert.equal(r.launches.length, 0);
});

test("demasiados pedidos: espera 10, 20 e no máximo 30 minutos", async () => {
  const limit = error(429, "TooManyRequests");
  const r = await run({ launches: [limit, limit, limit, limit, created] });
  assert.equal(r.code, 0, r.output);
  [600, 1200, 1800, 1800].forEach((min, i) => assert.ok(r.waits[i]! >= min && r.waits[i]! <= min + 30, String(r.waits)));
});

test("erros definitivos: para em vez de insistir", async () => {
  for (const [reply, text] of [
    [error(400, "LimitExceeded"), /limite de máquinas/],
    [error(401, "NotAuthenticated"), /hora do PC/],
    [error(400, "InvalidParameter", "campo errado"), /campo errado/],
  ] as const) {
    const r = await run({ launches: [reply] });
    assert.equal(r.code, 1, r.output);
    assert.equal(r.launches.length, 1);
    assert.match(r.log, text);
  }
});

test("região não principal ou conta por ligar: para antes de criar", async () => {
  const region = await run({ homeRegion: "eu-madrid-1" });
  assert.equal(region.code, 1);
  assert.match(region.log, /não é a principal/);
  const profile = await run({ profile: false });
  assert.equal(profile.code, 1);
  assert.match(profile.log, /passo 2/);
  assert.equal(region.launches.length + profile.launches.length, 0);
});
