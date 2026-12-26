import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { startGateway, type Gateway } from "./gateway.ts";

describe("OpenClaw real sem o plugin", () => {
  let gw: Gateway;
  before(async () => { gw = await startGateway({ plugin: false }); });
  after(() => gw?.stop());

  test("a configuração-base continua a recusar tudo acima do nível 1", async () => {
    for (const tool of ["agents_list", "write", "exec", "message", "web_fetch", "automations"]) {
      assert.equal((await gw.invoke(tool)).status, 404, tool);
    }
    assert.equal(existsSync(join(gw.dataDir, "audit.jsonl")), false);
  });
});
