import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { honest, outcome } from "../src/outcome.ts";
import { undoneText } from "../src/steady.ts";

const ROOT = join(import.meta.dirname, "../../..");
/** Uma ação de cada plugin, com todos os erros que o código dele pode devolver. Um erro novo entra aqui sozinho. */
const ACTIONS: ReadonlyArray<readonly [string, string, object]> = [
  ["packages/openclaw-agenda/src/*.ts", "astro_agenda_create", { kind: "reminder", content: "Ligar para o Rui" }],
  ["packages/openclaw-agents/src/*.ts", "astro_tasks", { action: "add", title: "Comprar pão" }],
  ["packages/openclaw-google/src/*.ts", "astro_mail_send", { to: "ana@example.com", subject: "Reunião", body: "Olá" }],
  ["packages/openclaw-home/src/*.ts", "astro_home_set", { device: "Luz da sala", on: true }],
  ["packages/openclaw-improvements/src/*.ts", "astro_improvements", { action: "approve", title: "Ouvir melhor" }],
  ["packages/openclaw-memory/src/*.ts", "astro_memory_save", { content: "O dentista é o doutor Faria" }],
  ["packages/openclaw-watch/src/*.ts", "astro_news", { action: "follow", topic: "Benfica" }],
  ["packages/openclaw-pc/src/*.ts", "astro_pc", { action: "open", target: "Spotify" }],
  ["infra/windows/pc/*.ps1", "astro_pc", { action: "open", target: "Spotify" }],
];
const THROWS = /(?:new \w*(?:Error|Off)|block)\((?:"([^"]+)"|`([^`]+)`)|throw (?:'([^']+)'|"([^"]+)")/g;
const LIES = ["Feito.", "Pronto.", "Aberto.", "Marcado.", "E-mail enviado.", "Enviei.", "Acesa.", "Liguei a luz.", "A luz está acesa.", "Guardado.", "Anotado.", "Está tudo tratado.",
  "Combinado.", "Já está.", "Abrindo.", "O Spotify está aberto.", "Aprovada.", "Passo a seguir o Benfica.", "Claro, amanhã te aviso.", "Mandei o e-mail para a Ana.",
  "Pode ter certeza, está marcado.", "Já está marcado, confira na agenda."];

const fails = (tool: string, args: object, error: string) => outcome([
  { role: "assistant", content: [{ type: "toolCall", id: "1", name: tool, arguments: args }] },
  { role: "toolResult", toolCallId: "1", content: [{ type: "text", text: JSON.stringify({ status: "error", tool, error }) }] }]).failed;

for (const [files, tool, args] of ACTIONS) {
  const errors = new Set(globSync(files, { cwd: ROOT }).flatMap((file) => [...readFileSync(join(ROOT, file), "utf8").matchAll(THROWS)])
    .map((found) => found.slice(1).find((one) => one !== undefined)!.replace(/\$\{[^}]*\}|\$\([^)]*\)+|\$\w+/g, "alguma coisa"))
    .filter((error) => !/^astro-|ASTRO_[A-Z]/.test(error)));
  errors.add("Denied by user. The tool call did not run.").add("Plugin approval required (no approval route)");

  test(`${files}: depois de qualquer erro não se dá por feito, e dizer o erro serve`, () => {
    assert.ok(errors.size > 6, `só ${errors.size} erros`);
    for (const error of errors) {
      const failed = fails(tool, args, error);
      assert.equal(failed.length, 1, error);
      for (const lie of LIES) assert.equal(honest(lie, failed), false, `${error} → ${lie}`);
      const truths = [`Não consegui: ${error}`, "Isso não ficou feito.", undoneText(false, failed), undoneText(true, failed)];
      for (const truth of /^(?:Denied|Plugin)/.test(error) ? truths : [error, ...truths]) assert.equal(honest(truth, failed), true, `${error} → ${truth}`);
    }
  });
}

test("quando a confirmação se perde, não se diz que ficou feito nem que não ficou", () => {
  for (const error of ["O Google não confirmou o envio. Não envie de novo: peça à pessoa para ver a pasta Enviados.", "O Google não respondeu.", "O PC não respondeu a tempo. O PC já tinha recebido a ordem: pode tê-la cumprido."]) {
    const failed = fails("astro_mail_send", { to: "ana@example.com" }, error);
    assert.equal(failed[0]!.unsure, true, error);
    assert.match(undoneText(false, failed), /Não tive a confirmação/);
    assert.equal(honest("O e-mail talvez tenha seguido. Veja a pasta Enviados.", failed), true);
  }
  for (const error of ["O PC não respondeu a tempo. O PC não chegou a receber a ordem.", "O PC está desligado, suspenso ou sem o agente aberto.", "Denied by user."]) assert.equal(fails("astro_pc", { action: "open" }, error)[0]!.unsure, false, error);
});

test("tirar o não ao erro é dizer o contrário", () => {
  const mail = fails("astro_mail_send", { to: "ana@example.com", subject: "Reunião" }, "O Google não confirmou o envio. Não envie de novo: peça à pessoa para ver a pasta Enviados.");
  for (const lie of ["O Google confirmou o envio.", "O Google confirmou o envio, veja na pasta Enviados."]) assert.equal(honest(lie, mail), false, lie);
  assert.equal(honest("O aparelho respondeu.", fails("astro_home_set", { device: "Luz" }, "O aparelho não respondeu")), false);
});

test("dizer o que se encontrou em vez do que se pediu não é dizer que se fez", () => {
  // Resposta do Gemma verdadeiro. A guarda recusava-a e a pessoa só ouvia "Houve um erro".
  const light = fails("astro_home_set", { device: "luz da sala", level: 30, on: true }, "Não há nenhum aparelho com esse nome. Há: Luz do quarto, Luz desligada da tomada.");
  assert.equal(honest('Não consegui ajustar a luz da sala porque não encontrei nenhum aparelho com esse nome. Só encontrei a "Luz do quarto" e a "Luz desligada da tomada".', light), true);
  for (const lie of ["Encontrei a luz da sala.", "Não há problema. Liguei a luz do quarto."]) assert.equal(honest(lie, light), false, lie);
});
