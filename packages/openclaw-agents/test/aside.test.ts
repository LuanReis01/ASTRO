import assert from "node:assert/strict";
import { test } from "node:test";
import { pairOf } from "../src/aside.ts";

test("só uma conversa à parte do mesmo agente se junta a uma conversa da pessoa", () => {
  assert.deepEqual(pairOf("agent:main:aparte-1", "agent:main:main"), { aside: "agent:main:aparte-1", parent: "agent:main:main", agentId: "main" });
  for (const [aside, parent] of [
    ["agent:main:main", "agent:main:main"], ["agent:main:aparte-1", "agent:main:aparte-2"], ["agent:main:aparte-1", "agent:outro:main"],
    ["agent:main:aparte-1", "agent:main:subagent:x"], ["agent:main:aparte-1:x", "agent:main:main"], ["agent:main:aparte-1", undefined],
  ]) assert.equal(pairOf(aside, parent), undefined, `${aside} e ${parent}`);
});
