import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutFact, ago, byAge, byUrgency, coming, day, dueNow, matches, moment, noticesOf, schedule, stateOf, type Appliance, type Fact, type Task } from "../app/panel.ts";

const NOW = new Date(2026, 11, 29, 12, 0);

test("procura sem ligar a acentos, maiúsculas nem à ordem das palavras", () => {
  assert.ok(matches("O carro é um Renault Clio de São João", "sao CLIO"));
  assert.ok(matches("Qualquer coisa", ""));
  assert.equal(matches("O carro é um Renault", "carro azul"), false);
});

test("diz de onde veio um facto e até quando vale", () => {
  const fact: Fact = { id: "1", kind: "fact", content: "x", source: "user", at: NOW.getTime() - 3_600_000, validUntil: null, past: false };
  assert.equal(aboutFact(fact, NOW.getTime()), "Dito por você · hoje às 11:00");
  assert.match(aboutFact({ ...fact, source: "assistant", validUntil: `${new Date().getFullYear()}-01-03`, past: true }, NOW.getTime()), /^Deduzido por mim · hoje às 11:00 · valeu até 3 de jan\.$/);
  assert.match(aboutFact({ ...fact, source: "external" }, NOW.getTime()), /^Lido fora, não dito por você/);
});

test("arruma as tarefas por urgência e não mostra grupos vazios", () => {
  const task = (id: number, due: string | null): Task => ({ id, title: `t${id}`, project: null, notes: null, due, status: "open" });
  assert.deepEqual(byUrgency([task(1, "2026-12-28"), task(2, "2026-12-29"), task(3, "2027-01-02"), task(4, null)], "2026-12-29").map(([name, some]) => [name, some.map(({ id }) => id)]),
    [["Atrasadas", [1]], ["Hoje", [2]], ["Próximas", [3]], ["Sem prazo", [4]]]);
  assert.deepEqual(byUrgency([], "2026-12-29"), []);
});

test("datas e horas como se dizem", () => {
  assert.equal(day("2026-12-31", NOW), "31 de dez.");
  assert.equal(day("2027-01-02", NOW), "2 de jan. de 2027");
  assert.equal(moment(new Date(2026, 11, 29, 18, 5).getTime(), NOW), "hoje às 18:05");
  assert.equal(moment(new Date(2026, 11, 30, 9, 0).getTime(), NOW), "amanhã às 09:00");
  assert.match(moment(new Date(2027, 0, 4, 9, 0).getTime(), NOW), /^seg\., 4 de jan\. de 2027 às 09:00$/);
  assert.equal(ago(NOW.getTime() - 30_000, NOW.getTime()), "agora mesmo");
  assert.equal(ago(NOW.getTime() - 61 * 60_000, NOW.getTime()), "há 1 hora");
  assert.equal(ago(NOW.getTime() - 72 * 3_600_000, NOW.getTime()), "há 3 dias");
});

test("diz como está cada aparelho e quando corre cada rotina", () => {
  const one = (over: Partial<Appliance>): Appliance => ({ id: "x", name: "x", kind: "light", available: true, on: true, can: [], ...over });
  assert.equal(stateOf(one({ level: 80 })), "Ligada, 80%");
  assert.equal(stateOf(one({ on: false, level: 80 })), "Desligada");
  assert.equal(stateOf(one({ available: false })), "Sem resposta: sem energia ou sem ligação");
  assert.equal(stateOf(one({ kind: "cover", on: false })), "Fechada");
  assert.equal(stateOf(one({ kind: "climate", temperature: 21.5, measured: 19 })), "Ligado, pedidos 21,5 °C, medidos 19 °C");
  assert.equal(schedule({ time: null, days: [] }), "Só quando você pede");
  assert.equal(schedule({ time: "07:00", days: [5, 4, 3, 2, 1] }), "Dias úteis às 07:00");
  assert.equal(schedule({ time: "23:00", days: [5, 1] }), "Toda semana, seg., sex. às 23:00");
});

test("a agenda junta lembretes e calendário por ordem, sem o que já passou nem o que é para depois de amanhã", () => {
  const at = (date: number, hour: number) => new Date(2026, 11, date, hour).getTime();
  const own = (id: string, when: number, kind: "reminder" | "task" = "reminder") => ({ id, kind, content: id, at: when, repeat: null });
  const meeting = (title: string, date: string, time: string | null, allDay = false) => ({ title, date, time, allDay, location: title === "Dentista" ? "Rua Nova" : null });
  const lines = coming([own("Regar", at(29, 18)), own("Notícias", at(30, 8), "task"), own("Depois", at(31, 9))],
    [meeting("Dentista", "2026-12-29", "15:00"), meeting("Passou", "2026-12-29", "11:00"), meeting("Feriado", "2026-12-30", null, true), meeting("Viagem", "2026-12-29", null)], NOW);
  assert.deepEqual(lines.map(({ what, at: when, about }) => [what, when, ...about]), [
    ["Viagem", "hoje, em andamento"], ["Dentista", "hoje às 15:00", "Rua Nova"], ["Regar", "hoje às 18:00", "lembrete"],
    ["Feriado", "amanhã, o dia todo"], ["Notícias", "amanhã às 08:00", "faço eu"]]);
});

test("as tarefas mais urgentes vêm primeiro, e a conta inclui as que não cabem", () => {
  const task = (id: number, due: string | null): Task => ({ id, title: `t${id}`, project: null, notes: null, due, status: "open" });
  const late = [1, 2, 3, 4, 5, 6].map((id) => task(id, `2026-12-${20 + id}`));
  const { urgent, shown } = dueNow([task(9, null), task(8, "2027-02-01"), ...late.reverse()], "2026-12-29");
  assert.equal(urgent, 6);
  assert.deepEqual(shown.map(({ id }) => id), [1, 2, 3, 4, 5]);
  assert.deepEqual(dueNow([task(9, null), task(8, "2027-02-01")], "2026-12-29").shown.map(({ id }) => id), [8, 9]);
});

test("os avisos mostram primeiro as avarias, e só o que ele avisou hoje", () => {
  const at = NOW.getTime();
  const status = { problems: [{ text: "A voz parou", since: at - 60_000 * 5 }] } as unknown as Parameters<typeof noticesOf>[0];
  const diary = { today: [{ at, clock: "15:00", kind: "notice", what: "Vai chover" }, { at, clock: "14:55", kind: "notice", what: "A voz parou" }, { at, clock: "14:00", kind: "action", what: "Marquei" }], yesterday: [] } as unknown as Parameters<typeof noticesOf>[1];
  assert.deepEqual(noticesOf(status, diary, at).map(({ what, about, bad }) => [what, about, bad]), [["A voz parou", "há 5 minutos", true], ["Vai chover", "15:00", false]]);
  assert.deepEqual(noticesOf(undefined, undefined, at), []);
});

test("o histórico separa-se por altura", () => {
  const chat = (time: Date) => ({ time: time.getTime() });
  assert.deepEqual(byAge([chat(NOW), chat(new Date(2026, 11, 28, 23, 59)), chat(new Date(2026, 11, 23)), chat(new Date(2026, 10, 1))], NOW).map(([name, some]) => [name, some.length]),
    [["Hoje", 1], ["Ontem", 1], ["Últimos 7 dias", 1], ["Antes", 1]]);
  assert.deepEqual(byAge([], NOW), []);
});
