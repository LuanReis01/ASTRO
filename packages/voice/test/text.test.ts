import assert from "node:assert/strict";
import { test } from "node:test";
import { speakable } from "../src/text.ts";

const cases: readonly (readonly [written: string, spoken: string])[] = [
  ["Custa R$ 1.250,00 e chega amanhã.", "Custa 1250 reais e chega amanhã."],
  ["Foram R$ 1,00 e R$ 3,5.", "Foram 1 real e 3 reais e 50 centavos."],
  ["São 20 € ou US$ 21,99", "São 20 euros ou 21 dólares e 99 centavos"],
  ["O total é R$ 90.", "O total é 90 reais."],
  ["Reunião às 14h30, almoço às 13h e voo às 21:05.", "Reunião às 14 e 30, almoço às 13 horas e voo às vinte e uma horas e 5."],
  ["Começa à 1h ou às 2h.", "Começa à uma hora ou às duas horas."],
  ["Prazo: 27/12/2026 ou 01/03/2027.", "Prazo: 27 de dezembro de 2026 ou primeiro de março de 2027."],
  ["Faz 18 °C, com 65% de umidade e vento de 1 km/h.", "Faz 18 graus, com 65 por cento de umidade e vento de 1 quilômetro por hora."],
  ["São 21 km.", "São 21 quilômetros."],
  ["**Pronto**, veja a [agenda](https://exemplo.pt/a?b=1) ou https://exemplo.pt/x.", "Pronto, veja a agenda ou link."],
  ["## Hoje\n- Café\n- Reunião com o João\n\nSó isso.", "Hoje. Café. Reunião com o João. Só isso."],
  ["Rode isto:\n```bash\nrm x\n```\nE pronto 🎉", "Rode isto: O código está na tela. E pronto"],
  ["Tem 1.234.567 linhas e a versão 24.24.0", "Tem 1234567 linhas e a versão 24.24.0"],
  ["O arquivo nome_do_arquivo.txt tem 3 páginas.", "O arquivo nome_do_arquivo.txt tem 3 páginas."],
  ["São 3 homens, 14 horas e 2 maçãs.", "São 3 homens, 14 horas e 2 maçãs."],
];

for (const [written, spoken] of cases) {
  test(`diz: ${spoken}`, () => assert.equal(speakable(written), spoken));
}
