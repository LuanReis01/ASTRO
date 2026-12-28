import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LaterList } from "../src/later.ts";

const request = (to: string, sessionKey = "agent:main:a") => ({ toolName: "astro_mail_send", params: { to: [to] }, sessionKey, level: 2 as const });

test("guarda os pedidos entre arranques, sem repetidos, e cada um só se decide uma vez", () => {
  const path = join(mkdtempSync(join(tmpdir(), "astro-later-")), "por-autorizar.json");
  const list = new LaterList(path);
  for (const to of ["a@x.pt", "b@x.pt", "a@x.pt"]) list.add(request(to));
  assert.deepEqual(new LaterList(path).all().map(({ params }) => params["to"]), [["b@x.pt"], ["a@x.pt"]]);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const { id } = list.all()[0]!;
  assert.equal(list.take(id), true);
  assert.equal(list.take(id), false);
  assert.equal(list.get(id), undefined);
});

test("ao fim de 7 dias desaparecem, e só ficam os 20 mais recentes", () => {
  let now = 0;
  const list = new LaterList(join(mkdtempSync(join(tmpdir(), "astro-later-")), "l.json"), () => now);
  for (let i = 0; i < 25; i++) list.add(request(`${i}@x.pt`));
  assert.equal(list.all().length, 20);
  assert.deepEqual(list.all()[0]?.params["to"], ["5@x.pt"]);
  now = 7 * 86_400_000;
  assert.equal(list.all().length, 0);
});

test("o modelo sabe uma vez, e só na conversa certa, o que se decidiu", () => {
  const list = new LaterList(join(mkdtempSync(join(tmpdir(), "astro-later-")), "l.json"));
  list.note("agent:main:a", "feito");
  assert.deepEqual(list.news("agent:main:b"), []);
  assert.deepEqual(list.news("agent:main:a"), ["feito"]);
  assert.deepEqual(list.news("agent:main:a"), []);
});
