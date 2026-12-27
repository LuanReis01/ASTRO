import assert from "node:assert/strict";
import { test } from "node:test";
import { speakable } from "../src/text.ts";

const cases: readonly (readonly [written: string, spoken: string])[] = [
  ["Custa R$ 1.250,00 e chega amanhã.", "Custa mil duzentos e cinquenta reais e chega amanhã."],
  ["Foram R$ 1,00 e R$ 3,5.", "Foram um real e três reais e cinquenta centavos."],
  ["São 20 € ou US$ 21,99", "São vinte euros ou vinte e um dólares e noventa e nove centavos"],
  ["O total é R$ 90. Sobram R$ 0,50 de R$ 2.000.000.", "O total é noventa reais. Sobram cinquenta centavos de dois milhões de reais."],
  ["Reunião às 14h30, almoço às 13h e voo às 21:05.", "Reunião às quatorze e meia, almoço às treze horas e voo às vinte e uma horas e cinco."],
  ["Começa à 1h ou às 2h15.", "Começa à uma hora ou às duas e quinze."],
  ["Prazo: 27/12/2026 ou 01/03/2027.", "Prazo: vinte e sete de dezembro de dois mil e vinte e seis ou primeiro de março de dois mil e vinte e sete."],
  ["Faz 18 °C, com 65% de umidade e vento de 1 km/h.", "Faz dezoito graus, com sessenta e cinco por cento de umidade e vento de um quilômetro por hora."],
  ["Faz -3 °C e choveu 2,5 mm.", "Faz menos três graus e choveu dois vírgula cinco milímetros."],
  ["São 21 km.", "São vinte e um quilômetros."],
  ["**Pronto**, veja a [agenda](https://exemplo.pt/a?b=1) ou https://exemplo.pt/x.", "Pronto, veja a agenda ou link."],
  ["## Hoje\n- Café\n- Reunião com o João\n\nSó isso.", "Hoje. Café. Reunião com o João. Só isso."],
  ["Rode isto:\n```bash\nrm x\n```\nE pronto 🎉", "Rode isto: O código está na tela. E pronto"],
  ["Tem 1.234.567 linhas e a versão 24.24.0", "Tem um milhão duzentas e trinta e quatro mil quinhentas e sessenta e sete linhas e a versão vinte e quatro ponto vinte e quatro ponto zero"],
  ["O arquivo nome_do_arquivo.txt tem 3 páginas.", "O arquivo nome_do_arquivo.txt tem três páginas."],
  ["São 2 homens, 22 horas, 2 dias, 1 maçã e 200 mensagens.", "São dois homens, vinte e duas horas, dois dias, uma maçã e duzentas mensagens."],
  ["Você tem 2 reuniões, 1 em casa e 2 para depois.", "Você tem duas reuniões, um em casa e dois para depois."],
  ["De 10-15 pessoas, na 2ª porta do 1º andar.", "De dez a quinze pessoas, na segunda porta do primeiro andar."],
  ["São 1100, 1001, 2020, 100 e 1101.", "São mil e cem, mil e um, dois mil e vinte, cem e mil cento e um."],
  ["Ligue para 98765-4321, código 0042.", "Ligue para nove oito sete seis cinco, quatro três dois um, código zero zero quatro dois."],
  ["O PDF da NASA está no HD, a CPU está OK e o SUS também.", "O pê dê éfe da Nasa está no agá dê, a cê pê u está oquei e o Sus também."],
  ["ASTRO no século XXI, capítulo IV, em MP3.", "Astro no século vinte e um, capítulo quatro, em eme pê três."],
  ["NÃO esqueça.", "NÃO esqueça."],
  ["O Dr. Paulo (cardiologista) ligou... e a Sra. Ana — a vizinha — também.", "O doutor Paulo, cardiologista, ligou, e a senhora Ana, a vizinha, também."],
  ["Compre pão, leite, etc. Depois volte (se der).", "Compre pão, leite, etcétera. Depois volte, se der."],
];

for (const [written, spoken] of cases) {
  test(`diz: ${spoken}`, () => assert.equal(speakable(written), spoken));
}
