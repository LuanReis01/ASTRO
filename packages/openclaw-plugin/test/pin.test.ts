import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isStrong, Pin } from "../src/pin.ts";

const setup = () => {
  const path = join(mkdtempSync(join(tmpdir(), "astro-pin-")), "pin.json");
  const clock = { now: 1_000_000 };
  return { path, clock, pin: new Pin(path, () => clock.now) };
};

test("recusa um PIN curto, com letras ou fácil de adivinhar", () => {
  for (const pin of ["12345", "1234567", "12345a", "111111", "123456", "987654", "121212", "123123", "", 482913, undefined]) assert.equal(isStrong(pin), false, String(pin));
  for (const pin of ["482913", "000417"]) assert.equal(isStrong(pin), true, pin);
});

test("cria, verifica, e só muda com o atual", async () => {
  const { path, pin } = setup();
  assert.deepEqual(await pin.check("482913"), { ok: false, reason: "missing" });
  assert.deepEqual(await pin.set("123456", undefined), { ok: false, reason: "weak" });
  assert.equal(pin.exists(), false);
  assert.deepEqual(await pin.set("482913", undefined), { ok: true });
  assert.doesNotMatch(readFileSync(path, "utf8"), /482913/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(await pin.check("482913"), { ok: true });
  assert.deepEqual(await pin.set("570264", undefined), { ok: false, reason: "wrong", left: 4 });
  assert.deepEqual(await pin.set("570264", "482913"), { ok: true });
  assert.equal((await pin.check("482913")).ok, false);
  assert.deepEqual(await pin.check("570264"), { ok: true });
});

test("ao fim de 5 enganos bloqueia, mesmo com o PIN certo, seguidos ou ao mesmo tempo, e depois de reiniciar", async () => {
  const { path, clock, pin } = setup();
  await pin.set("482913", undefined);
  const wrong = await Promise.all(Array.from({ length: 6 }, () => pin.check("000001")));
  assert.deepEqual(wrong.map((r) => r.ok || (r.reason === "wrong" ? r.left : r.reason)), [4, 3, 2, 1, "locked", "locked"]);
  assert.deepEqual(await new Pin(path, () => clock.now).check("482913"), { ok: false, reason: "locked", minutes: 15 });
  clock.now += 15 * 60_000;
  // Continua com uma só tentativa de cada vez.
  assert.deepEqual(await pin.check("000001"), { ok: false, reason: "locked", minutes: 15 });
  clock.now += 15 * 60_000;
  assert.deepEqual(await pin.check("482913"), { ok: true });
  assert.deepEqual(await pin.check("000001"), { ok: false, reason: "wrong", left: 4 });
});

test("um ficheiro estragado não conta como não haver PIN", async () => {
  const { path, pin } = setup();
  writeFileSync(path, "{");
  await assert.rejects(pin.set("482913", undefined));
  assert.throws(() => pin.exists());
});
