/** Um assunto: uma palavra que aparece em mais do que uma memória, como "Lyon", "irmã" ou "carro". */
export interface Subject { readonly name: string; readonly ids: readonly string[] }

/** Palavras que se repetem sem dizerem de que trata a memória. Sem acentos e no singular. */
const EMPTY = new Set((
  // Gramática.
  "a o e um uma num numa dum duma de do da no na em por para com sem ao que se ou mas nem ja nao sim tambem ainda so mais menos muito pouco todo toda tudo nada cada outro outra mesmo mesma "
  + "sobretudo direto direta apenas quase tao tanto tanta entao assim alem este esta esse essa isto isso aquele aquela aquilo ele ela eles elas eu tu voce nos lhe me te seu sua meu minha dele dela pelo pela como quando onde quem qual porque entre sobre ate "
  + "desde depois antes durante perto longe dentro fora cima baixo sempre nunca aqui ali la bem mal melhor pior grande pequeno pequena novo nova bom boa primeiro primeira ultimo ultima "
  + "proximo proxima duas dois tres quatro cinco seis sete oito nove dez onze doze vez coisa tipo forma parte lado meio favorito favorita principal alguem algum alguma nenhum nenhuma "
  // Verbos do dia a dia.
  + "ser estar ter haver ir vir fazer dizer dar ver poder querer dever saber ficar por usar gostar preferir costumar precisar chamar levar trazer deixar comecar acabar terminar pagar comprar "
  + "e sao foi era sera fosse seja esta estao estava tem tinha teve tenha ha vai vao foi ia vem veio faz fazem fez feito feita diz disse da deu ve viu pode podem quer querem deve sabe fica ficam ficou "
  + "usa usam usou gosta gostam prefere preferem costuma precisa chama chamam leva traz deixa deixou comeca acaba termina paga compra come bebe comem bebem mora vive trabalha detesta odeia adora esteve sendo sido "
  // Tempo.
  + "hoje amanha ontem dia semana mes ano hora minuto manha tarde noite madrugada data prazo segunda terca quarta quinta sexta sabado domingo feira "
  + "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro primavera verao outono inverno euro real dolar pessoa usuario utilizador astro"
).split(" "));

/** Um assunto que está em quase tudo já não junta nada. */
const MOST = { least: 6, share: 0.25 } as const;

const bare = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Igual com e sem acento, e no singular. Só para comparar: nunca se mostra. */
const fold = (word: string) => bare(word).replace(/oes$|aes$/, "ao").replace(/([aeo])is$/, "$1l").replace(/ns$/, "m").replace(/([rz])es$/, "$1").replace(/([aeiou])s$/, "$1");

/** Entre "irmã" e "irma", mostra-se a bem escrita. */
const accents = (word: string) => word.normalize("NFD").length - word.length;

/** Os assuntos que juntam memórias, dos mais falados para os menos. As mesmas memórias dão sempre os mesmos assuntos. */
export function subjectsOf(memories: ReadonlyArray<{ readonly id: string; readonly content: string }>): Subject[] {
  const found = new Map<string, { ids: Set<string>; names: Map<string, number> }>();
  for (const { id, content } of memories) {
    for (const [said] of content.normalize("NFC").matchAll(/\p{L}[\p{L}\d]*(?:-[\p{L}\d]+)*/gu)) {
      const word = said.replace(/-(?:se|me|te|lhes?|nos|l?[oa]s?)$/i, "");
      const key = fold(word);
      if (word.length < 3 || EMPTY.has(key) || EMPTY.has(bare(word))) continue;
      const one = found.get(key) ?? { ids: new Set(), names: new Map() };
      one.ids.add(id);
      one.names.set(word, (one.names.get(word) ?? 0) + 1);
      found.set(key, one);
    }
  }
  const most = Math.max(MOST.least, Math.floor(memories.length * MOST.share));
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...found].filter(([, { ids }]) => ids.size > 1 && ids.size <= most)
    .map(([key, { ids, names }]) => ({ key, ids: [...ids].sort(order), name: [...names].sort((a, b) => b[1] - a[1] || accents(b[0]) - accents(a[0]) || order(a[0], b[0]))[0]![0] }))
    .sort((a, b) => b.ids.length - a.ids.length || order(a.key, b.key))
    .map(({ name, ids }) => ({ name, ids }));
}
