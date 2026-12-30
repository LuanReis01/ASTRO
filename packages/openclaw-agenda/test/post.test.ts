import assert from "node:assert/strict";
import { test } from "node:test";
import { postNotice, type Posting } from "../src/post.ts";

type Entry = Record<string, unknown>;
/** Um OpenClaw com estas conversas. As de `changed` mudam entre a leitura e a escrita. */
function fake(entries: Record<string, Entry>, { changed = [], failed = [] }: { changed?: string[]; failed?: string[] } = {}) {
  const written: string[] = [];
  const runtime = {
    system: {
      captureSessionGeneration: async ({ sessionKey }: { sessionKey: string }) => (sessionKey in entries ? { sessionKey } : undefined),
      postSessionNotice: async ({ generation: { sessionKey } }: { generation: { sessionKey: string } }) => {
        if (failed.includes(sessionKey)) return { status: "failed", stage: "transcript", error: "disco" };
        if (changed.includes(sessionKey)) return { status: "skipped", reason: "session-changed" };
        written.push(sessionKey);
        return { status: "posted", delivered: true };
      },
    },
    agent: { session: { listSessionEntriesAsync: async () => Object.entries(entries).map(([sessionKey, entry]) => ({ sessionKey, entry })) } },
  } as unknown as Posting;
  return { written, post: (sessionKey: string) => postNotice(runtime, sessionKey, { type: "t", text: "olá" }, "k") };
}

test("escreve na conversa guardada, mesmo que outra seja mais recente", async () => {
  const { written, post } = fake({ "agent:main:a": { lastInteractionAt: 1 }, "agent:main:b": { lastInteractionAt: 2 } });
  assert.equal(await post("agent:main:a"), "agent:main:a");
  assert.deepEqual(written, ["agent:main:a"]);
});

test("com a conversa apagada, escreve só na mais recente da pessoa", async () => {
  const { written, post } = fake({
    "agent:main:velha": { lastInteractionAt: 1 }, "agent:main:nova": { lastInteractionAt: 5 }, "agent:main:meio": { lastInteractionAt: 3 },
    "agent:main:cron:x": { lastInteractionAt: 9 }, "agent:main:subagent:x": { lastInteractionAt: 9 }, "agent:main:explicit:x": { lastInteractionAt: 9 },
    "agent:main:arquivada": { lastInteractionAt: 9, archivedAt: 9 }, "agent:main:privada": { lastInteractionAt: 9, incognito: true },
    "agent:main:plugin": { lastInteractionAt: 9, pluginOwnerId: "x" }, "agent:main:filha": { lastInteractionAt: 9, spawnedBy: "agent:main:nova" },
    "agent:main:sem-fala": { updatedAt: 9 },
  });
  assert.equal(await post("agent:main:apagada"), "agent:main:nova");
  assert.deepEqual(written, ["agent:main:nova"]);
});

test("se a mais recente também desaparece, passa à seguinte", async () => {
  const { post } = fake({ "agent:main:a": { lastInteractionAt: 1 }, "agent:main:b": { lastInteractionAt: 2 } }, { changed: ["agent:main:b"] });
  assert.equal(await post("agent:main:apagada"), "agent:main:a");
});

test("sem conversa nenhuma não escreve, e uma falha não passa a outra conversa", async () => {
  assert.equal(await fake({}).post("agent:main:apagada"), undefined);
  const { written, post } = fake({ "agent:main:a": { lastInteractionAt: 1 }, "agent:main:b": { lastInteractionAt: 2 } }, { failed: ["agent:main:a"] });
  await assert.rejects(post("agent:main:a"), /disco/);
  assert.deepEqual(written, []);
});
