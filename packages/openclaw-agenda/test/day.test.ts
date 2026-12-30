import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { agendaAsk, dayReply, mayAskAgenda } from "../src/day.ts";

/** Uma segunda-feira. */
const NOW = Date.parse("2026-12-28T10:00:00Z");
const ask = (message: string, following = false) => agendaAsk(message, "Europe/Lisbon", following, NOW);
const calendar = (...events: Array<[start: string | undefined, title: string, declined?: true]>) =>
  ({ external: false, starts: events.map(([start]) => start), events: events.map(([, title, declined]) => ({ title, when: "", declined })) });
const [today, tomorrow] = [ask("O que eu tenho hoje?")!, ask("O que eu tenho amanhã?")!];

describe("a agenda sem o modelo", () => {
  for (const [message, date, name] of [
    ["O que eu tenho amanhã?", "2026-12-29", "amanhã"], ["Astro, o que é que eu tenho marcado para sexta-feira?", "2027-01-01", "na sexta"], ["Qual é a minha agenda de hoje?", "2026-12-28", "hoje"],
    ["Minha agenda", "2026-12-28", "hoje"], ["Quais são os meus compromissos amanhã?", "2026-12-29", "amanhã"], ["Tenho algum compromisso no sábado?", "2027-01-02", "no sábado"], ["Tenho alguma coisa marcada amanhã?", "2026-12-29", "amanhã"],
  ] as const) test(message, () => assert.deepEqual([ask(message)?.date, ask(message)?.name], [date, name]));
  for (const message of ["O que eu tenho?", "O que eu tenho que comprar amanhã?", "Tenho reunião com a Ana amanhã?", "O que eu tenho esta semana?", "Marca dentista amanhã às dez", "O que eu tenho amanhã de manhã?", "E amanhã?"]) {
    test(`fica para o modelo: ${message}`, () => assert.equal(ask(message), undefined));
  }
  test("“e na quarta?” continua a pergunta anterior", () => assert.equal(ask("E na quarta?", true)?.date, "2026-12-30"));

  test("junta o calendário e os lembretes por ordem", () => {
    assert.equal(dayReply(tomorrow, [{ content: "Ligar para o Rui", at: "10:30" }], calendar(["15:00", "Dentista"], [undefined, "Férias da Ana"], ["09:00", "Recusado", true]), undefined, "11:00"),
      "Amanhã o senhor tem três coisas: o dia todo, Férias da Ana; às 10h30, Ligar para o Rui; às 15h, Dentista.");
    assert.equal(dayReply(tomorrow, [], undefined, undefined, "11:00"), "Você não tem nada marcado para amanhã.");
    assert.equal(dayReply(ask("Tenho algum compromisso no sábado?")!, [], calendar(), undefined, "11:00"), "Você não tem nada marcado para sábado.");
  });
  test("de hoje diz só o que falta, e as tarefas com prazo", () => {
    const day = calendar(["09:00", "Reunião"], ["13:00", "Almoço"]);
    assert.equal(dayReply(today, [], day, { tasks: [{ title: "Entregar o relatório", due: "" }], more: 0 }, "11:00"), "Hoje o senhor ainda tem uma coisa: às 13h, Almoço. E uma tarefa com prazo: Entregar o relatório.");
    assert.equal(dayReply(today, [], day, undefined, "14:00"), "Você não tem mais nada marcado para hoje.");
  });
  test("um título escrito por outra pessoa sai só como texto curto", () => {
    const said = dayReply(tomorrow, [], calendar(["15:00", `Ver https://mau.example/x **já** ${"a".repeat(200)}`]), undefined, "11:00");
    assert.doesNotMatch(said, /https?:|\*/);
    assert.ok(said.length < 160);
  });
  test("o modelo leva o calendário quando a pergunta pode ser sobre ele", () => {
    assert.ok(mayAskAgenda("Estou livre amanhã à tarde?") && mayAskAgenda("A que horas é a reunião?"));
    assert.ok(!mayAskAgenda("Conta uma piada") && !mayAskAgenda("Apaga a luz"));
  });
});
