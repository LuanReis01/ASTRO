import assert from "node:assert/strict";
import { test } from "node:test";
import { createMeetings } from "../src/meetings.ts";

const NOW = new Date("2026-12-28T23:30:00Z");
const DAYS = {
  "2026-12-28": { external: true, starts: ["15:00", undefined, undefined, "18:00"], events: [
    { title: "Dentista", when: "segunda, 15:00 a 16:00", location: "Rua Nova" }, { title: "Férias da Ana", when: "28 a 29, o dia todo" },
    { title: "Viagem", when: "domingo 23:00 a segunda 02:00" }, { title: "Recusado", when: "18:00", declined: true as const }] },
  "2026-12-29": { external: false, starts: [undefined], events: [{ title: "Férias da Ana", when: "28 a 29, o dia todo" }] },
};

test("o quadro leva hoje e amanhã, sem recusados nem repetidos", async () => {
  const found = await createMeetings("Europe/Lisbon", async (date) => DAYS[date as keyof typeof DAYS])(NOW);
  assert.deepEqual(found, [
    { title: "Dentista", date: "2026-12-28", time: "15:00", allDay: false, location: "Rua Nova" },
    { title: "Férias da Ana", date: "2026-12-28", time: null, allDay: true, location: null },
    { title: "Viagem", date: "2026-12-28", time: null, allDay: false, location: null },
  ]);
});

test("não pergunta ao Google a cada leitura, volta a tentar depois de uma falha, e sem conta não há nada", async () => {
  const asked: string[] = [];
  let broken = true;
  const meetings = createMeetings("Europe/Lisbon", async (date) => { asked.push(date); if (broken) throw new Error("caiu"); return undefined; });
  await assert.rejects(meetings(NOW));
  await assert.rejects(meetings(new Date(NOW.getTime() + 60_000)));
  assert.deepEqual(asked, ["2026-12-28", "2026-12-29"]);
  broken = false;
  assert.equal(await meetings(new Date(NOW.getTime() + 120_000)), undefined);
  assert.equal(asked.length, 4);
});
