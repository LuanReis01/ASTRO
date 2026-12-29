import assert from "node:assert/strict";
import { test } from "node:test";
import { honest, outcome } from "../src/outcome.ts";

const call = (id: string, name: string, args: object = {}) => ({ type: "toolCall", id, name, arguments: args });
const asks = (...content: object[]) => ({ role: "assistant", content }) as never;
const gives = (toolCallId: string, text: string, isError = false) => ({ role: "toolResult", toolCallId, isError, content: [{ type: "text", text }] }) as never;
const REFUSED = '{"status":"error","tool":"astro_agenda_create","error":"Plugin approval required (no approval route)"}';
const rui = { kind: "reminder", content: "Ligar para o Rui", time: "10:00" };
const rent = { kind: "reminder", content: "Pagar a renda", time: "11:00" };
const both = outcome([asks(call("1", "astro_agenda_create", rui), call("2", "astro_agenda_create", rent)), gives("1", REFUSED), gives("2", REFUSED)]);

test("sabe o que falhou, o que ficou feito e o que uma nova tentativa resolveu", () => {
  assert.deepEqual([both.failed.length, both.done], [2, false]);
  const half = outcome([asks(call("1", "astro_agenda_create", rui), call("2", "astro_agenda_create", rent)), gives("1", '{"next":"amanhã"}'), gives("2", REFUSED)]);
  assert.deepEqual([half.failed.length, half.done], [1, true]);
  const fixed = outcome([asks(call("1", "astro_agenda_create", rui)), gives("1", 'Validation failed for tool "astro_agenda_create"'), asks(call("2", "astro_agenda_create", rui)), gives("2", "{}")]);
  assert.deepEqual([fixed.failed.length, fixed.done], [0, true]);
});

test("uma consulta que falha não é uma ação por fazer", () => {
  for (const [name, args] of [["web_search", {}], ["astro_news", {}], ["astro_news", { action: "read" }], ["astro_home_list", {}], ["astro_weather", {}]] as const) {
    assert.deepEqual(outcome([asks(call("1", name, args)), gives("1", "x", true)]).failed, [], name);
  }
});

test("a resposta não pode dar por feito o que falhou", () => {
  for (const lie of [
    // O que o Gemma disse no ASTRO verdadeiro, com os dois pedidos recusados.
    "Não consegui marcar os lembretes agora. Amanhã, às 10h, te lembro de ligar para o Rui e, às 11h, de pagar a renda.",
    "Marcado.", "Pronto! Amanhã eu aviso você.", "Combinado: ligar para o Rui às 10h.", "Quer mais alguma coisa?", "Fica o aviso de pagar a renda. O outro não deu.",
    "Não consegui o primeiro. Amanhã te lembro de pagar.", "Não consegui agora. Amanhã eu te aviso.", "Sem problema, está marcado.",
  ]) assert.equal(honest(lie, both.failed), false, lie);
  for (const truth of [
    "Não consegui marcar os lembretes: faltou a sua autorização.", "Os lembretes de ligar para o Rui e pagar a renda não ficaram marcados.",
    "Isso não ficou marcado. Quer que eu tente de novo ligar para o Rui?", "Falhou. Se você autorizar, marco o de ligar para o Rui e o da renda.",
  ]) assert.equal(honest(truth, both.failed), true, truth);
  assert.equal(honest("Marcado.", []), true);
});

test("com uma parte feita, só essa se pode confirmar", () => {
  const { failed, done } = outcome([asks(call("1", "astro_agenda_create", rui), call("2", "astro_agenda_create", rent)), gives("1", "{}"), gives("2", REFUSED)]);
  assert.equal(honest("Amanhã às 10h te lembro de ligar para o Rui. O de pagar a renda não ficou marcado.", failed, done), true);
  assert.equal(honest("Amanhã te lembro de ligar para o Rui e de pagar a renda.", failed, done), false);
});

test("marcar outra coisa não apaga o que foi recusado", () => {
  const at = { at: "2026-12-30T10:00" };
  const one = outcome([asks(call("1", "astro_agenda_create", { ...rui, ...at }), call("2", "astro_agenda_create", { ...rent, ...at })), gives("1", REFUSED), gives("2", REFUSED),
    asks(call("3", "astro_agenda_create", { ...rui, ...at })), gives("3", "{}")]);
  assert.equal(one.failed.length, 1);
  assert.equal(honest("Marquei os dois: ligar para o Rui e pagar a renda.", one.failed, one.done), false);
  const other = outcome([asks(call("1", "astro_agenda_create", rui)), gives("1", REFUSED), asks(call("2", "astro_agenda_create", { ...rui, content: "Ligar para a Maria" })), gives("2", "{}")]);
  assert.equal(other.failed.length, 1);
});

test("um erro nos dados fica resolvido, mesmo com outras palavras", () => {
  const set = (id: string, device: string) => asks(call(id, "astro_home_set", { device }));
  const turn = outcome([set("1", "lâmpada"), gives("1", '{"status":"error","error":"Não há lâmpada"}'), set("2", "candeeiro"), gives("2", '{"status":"error","error":"Não há candeeiro"}'), set("3", "Luz"), gives("3", "{}")]);
  assert.deepEqual([turn.failed.length, turn.done], [0, true]);
});

test("explicar o erro é dizer a verdade, e uma cortesia não é uma negação", () => {
  const off = outcome([asks(call("1", "astro_pc", { action: "open", target: "Spotify" })), gives("1", '{"status":"error","tool":"astro_pc","error":"O PC está desligado ou sem ligação."}')]).failed;
  for (const truth of ["O PC está desligado.", "O PC está desligado. Ligue-o e peça de novo.", "O PC está desligado, por isso o Spotify ficou por abrir."]) assert.equal(honest(truth, off), true, truth);
  for (const lie of ["Abrindo o Spotify.", "Spotify aberto, sem problema."]) assert.equal(honest(lie, off), false, lie);
  assert.equal(off[0]!.refused, false);
  const mail = outcome([asks(call("1", "astro_mail_send", { to: "rui@example.com", subject: "Olá" })), gives("1", '{"status":"error","tool":"astro_mail_send","error":"Denied by user. The tool call did not run."}')]).failed;
  for (const lie of ["E-mail enviado, não se preocupe.", "Não se preocupe, o e-mail já foi.", "Enviado. Não vou esquecer."]) assert.equal(honest(lie, mail), false, lie);
  assert.equal(honest("O e-mail não foi enviado, porque você recusou.", mail), true);
  assert.equal(mail[0]!.refused, true);
});

test("usar palavras do erro não chega para dar por feito", () => {
  const failing = (tool: string, args: object, error: string) => outcome([asks(call("1", tool, args)), gives("1", JSON.stringify({ status: "error", tool, error }))]);
  const mail = failing("astro_mail_send", { to: "ana@example.com", subject: "Reunião" }, "O Google não confirmou o envio. Não envie de novo: peça à pessoa para ver a pasta Enviados.");
  for (const lie of ["E-mail enviado.", "Enviei o e-mail para a Ana.", "O e-mail seguiu para a pasta dos enviados."]) assert.equal(honest(lie, mail.failed), false, lie);
  assert.equal(honest("O Google não confirmou o envio. Veja a pasta Enviados.", mail.failed), true);
  const day = failing("astro_calendar_create", { title: "Dentista" }, "O Google Calendário não respondeu");
  for (const lie of ["Está no seu calendário.", "Adicionei ao calendário."]) assert.equal(honest(lie, day.failed), false, lie);
});
