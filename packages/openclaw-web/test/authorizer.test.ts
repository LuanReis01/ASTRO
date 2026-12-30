import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { registerAuthorizer } from "../src/authorizer.ts";

const ANA = [1, 0.1, 0];
const RUI = [0, 0.1, 1];
const audio = (voice: readonly number[] | undefined) => Buffer.from(JSON.stringify(voice ?? null)).toString("base64");

describe("a voz que autoriza", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-autoriza-"));
  const file = join(dir, "astro-web", "voz-que-autoriza.json");
  const before_ = process.env["OPENCLAW_STATE_DIR"];
  const socket = join(dir, "voz.sock");
  const logged: string[] = [];
  const methods = new Map<string, { run: (options: object) => Promise<void>; scope: string }>();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const voice = JSON.parse(Buffer.concat(chunks).toString()) as number[] | null;
    res.end(voice ? Buffer.from(Float32Array.from(voice).buffer) : "");
  });
  const call = async (name: string, params: object = {}) => {
    let answer: unknown;
    await methods.get(`astro.voice.owner.${name}`)!.run({ params, respond: (ok: boolean, payload: unknown) => { answer = ok ? payload : "falhou"; } });
    return answer;
  };
  before(async () => {
    process.env["OPENCLAW_STATE_DIR"] = dir;
    await new Promise<void>((ok) => server.listen(socket, ok));
    registerAuthorizer({
      registerGatewayMethod: (name: string, run: never, { scope }: { scope: string }) => methods.set(name, { run, scope }),
      logger: { info: (line: string) => logged.push(line), warn: (line: string) => logged.push(line) },
    } as never, socket);
  });
  after(() => {
    server.close();
    if (before_ === undefined) delete process.env["OPENCLAW_STATE_DIR"];
    else process.env["OPENCLAW_STATE_DIR"] = before_;
    rmSync(dir, { recursive: true, force: true });
  });

  test("sem gravação, ninguém autoriza por voz", async () => {
    assert.deepEqual(await call("get"), { known: false });
    assert.deepEqual(await call("check", { audio: audio(ANA) }), { his: false });
  });
  test("uma gravação que não soa às outras tem de se repetir, e nada fica guardado", async () => {
    assert.deepEqual(await call("learn", { audios: [ANA, ANA, RUI, ANA, undefined].map(audio) }), { again: [2, 4] });
    assert.deepEqual(await call("get"), { known: false });
    assert.equal(await call("learn", { audios: [audio(ANA)] }), "falhou");
  });
  test("depois de gravada, só ela passa, e no disco só há números que mais ninguém lê", async () => {
    assert.deepEqual(await call("learn", { audios: Array.from({ length: 6 }, () => audio(ANA)) }), { again: [] });
    assert.deepEqual(await call("get"), { known: true });
    assert.deepEqual(await call("check", { audio: audio([2, 0.3, 0.1]) }), { his: true });
    assert.deepEqual(await call("check", { audio: audio(RUI) }), { his: false });
    assert.deepEqual(await call("check", { audio: audio(undefined) }), { his: false });
    assert.equal(await call("check", { audio: 7 }), "falhou");
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")) as object), ["model", "voice", "at"]);
  });
  test("apaga-se quando a pessoa quiser", async () => {
    await call("forget");
    assert.deepEqual(await call("check", { audio: audio(ANA) }), { his: false });
  });
  test("só a página do dono chega aqui", () => assert.deepEqual([...new Set([...methods.values()].map(({ scope }) => scope))], ["operator.admin"]));
});
