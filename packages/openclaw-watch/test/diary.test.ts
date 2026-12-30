import assert from "node:assert/strict";
import { test } from "node:test";
import { asksDiary, diaryReply, type Line } from "../src/diary.ts";

test("percebe quando se pergunta o que ele fez, nos dois sotaques", () => {
  for (const [said, period] of [
    ["O que você fez hoje?", "today"], ["ASTRO, o que é que fizeste hoje?", "today"], ["O que fez enquanto eu estive fora?", "today"], ["Hoje o que é que você fez?", "today"],
    ["E o que você fez ontem?", "yesterday"], ["Me conta o que você fez ontem", "yesterday"], ["Mostra o seu diário de hoje", "today"],
    ["O que você fez enquanto eu dormia?", "night"], ["o que andaste a fazer esta noite", "night"], ["Que fizeste durante a noite?", "night"],
  ] as const) assert.equal(asksDiary(said), period, said);
  // Sem dizer quando, ou sobre outra pessoa, é conversa.
  for (const said of ["O que você fez?", "O que eu fiz hoje?", "O que aconteceu hoje?", "O que o Benfica fez ontem?", "O que você fez hoje no arquivo das despesas?", "/o que você fez hoje"]) assert.equal(asksDiary(said), undefined, said);
});

const line = (kind: Line["kind"], clock: string, what: string): Line => ({ at: 0, kind, clock, what });

test("conta o que fez e o que avisou, sem ler uma lista sem fim", () => {
  assert.match(diaryReply("yesterday", []), /^Ontem não mudei nada/);
  assert.equal(diaryReply("today", [line("action", "09:12", "mudar Luz do quarto"), line("notice", "10:00", "E-mail de Ana: [clique](https://x.example)")]),
    "Isto é o que eu fiz hoje, senhor:\n- 09:12: mudar Luz do quarto\n\nE avisei:\n- 10:00: E-mail de Ana: clique (https://x.example)");
  const many = diaryReply("night", Array.from({ length: 20 }, (_, i) => line("notice", "03:00", `aviso ${i}`)));
  assert.match(many, /^Isto é o que eu fiz durante a noite, senhor\. Só avisei:\n- 03:00: aviso 8\n/);
  assert.match(many, /mais 8 antes/);
});
