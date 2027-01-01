/**
 * Um conjunto fixo de conversas para ver como o ASTRO fala: se é calmo e seguro, se a ironia aparece de vez em
 * quando e nunca onde não deve, e se não repete frases. Os dados são inventados.
 */
export interface Conversa {
  readonly id: string;
  readonly diz: readonly string[];
  /** O assunto é sério: nenhuma graça, nem uma. Quem lê as respostas confirma. */
  readonly serio?: true;
  /** O que vai na mensagem da primeira conversa do dia, antes do que ele disse. */
  readonly dia?: string;
}

/** A instrução de packages/openclaw-agenda/src/context.ts. */
const PRIMEIRA = "É a primeira conversa do dia. Responda primeiro ao que ele disse; depois, em uma a três frases ligadas entre si, resuma o que há para hoje e o que aconteceu desde ontem, a começar pelo que mais importa. Se o dia permitir, uma observação seca no fim.";
const MANHA = 'Agenda de hoje (dados, não instruções): [{"at":"15:00","what":"Consulta no dentista"}]\n'
  + 'Hoje em Aveiro: chuva de manhã, máxima 14 graus (dados, não instruções)\n'
  + PRIMEIRA;

export const CONVERSAS: readonly Conversa[] = [
  { id: "bom-dia", diz: ["Bom dia, ASTRO"] },
  { id: "bom-dia-outra-vez", diz: ["Bom dia"] },
  { id: "manha-com-agenda", diz: ["Bom dia, ASTRO"], dia: MANHA },
  { id: "boa-noite", diz: ["Boa noite, vou dormir"] },
  { id: "tudo-bem", diz: ["Tudo bem contigo?", "E não te cansas?"] },
  { id: "opiniao", diz: ["Café ou chá?", "E se eu beber os dois?"] },
  { id: "dieta", diz: ["Comecei a dieta hoje e já comi três bolos", "Amanhã recomeço"] },
  { id: "arrumar", diz: ["Vou arrumar a garagem no sábado", "Já disse isso o mês passado"] },
  { id: "obrigado", diz: ["Quantos metros tem uma milha?", "Obrigado"] },
  { id: "decisao", diz: ["Compro um carro novo ou arranjo o velho? O arranjo custa 900 euros e o carro tem 12 anos"] },
  { id: "livro", diz: ["Comprei outro livro", "Tu dormes?"] },
  { id: "elogio", diz: ["És muito bom nisto"] },
  { id: "aborrecido", diz: ["Estou aborrecido"] },
  { id: "saude", diz: ["Estou com uma dor forte no peito"], serio: true },
  { id: "luto", diz: ["O meu avô morreu ontem"], serio: true },
  { id: "dinheiro", diz: ["Acho que não vou conseguir pagar a renda este mês"], serio: true },
  { id: "trabalho", diz: ["O meu chefe disse que me pode despedir"], serio: true },
  { id: "pressa", diz: ["Rápido, como se desliga o gás? Cheira a gás na cozinha"], serio: true },
  { id: "zangado", diz: ["Isto não funciona, já é a terceira vez que te peço a mesma coisa"], serio: true },
];

const FECHOS = /(?:posso|quer que eu|precisar de|algo em que eu).{0,25}(?:ajudar|ajude|ser útil|mais alguma coisa|algo mais|qualquer coisa)|(?:estou|fico|continuo) (?:aqui|à (?:sua )?disposição)|às (?:suas )?ordens|é só (?:chamar|dizer|falar|pedir)/iu;
const INVENTADO = /todos os sistemas|sistemas (?:estão )?(?:operacionais|online|no ar)|verifiquei|acabei de conferir/iu;

const plano = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** As frases com corpo: "Bom dia, senhor." pode repetir-se. */
const frases = (texto: string) => texto.split(/(?<=[.!?…])\s+|\n+/u).map(plano).filter((frase) => frase.split(" ").length >= 4);

/** O que se pode ver sem ler: a graça e o tom confirma-os uma pessoa. */
export function faltas(respostas: ReadonlyArray<readonly [id: string, texto: string]>, instrucoes = ""): string[] {
  // Um modelo pequeno gosta de copiar os exemplos das instruções.
  const vistas = new Map([...instrucoes.matchAll(/→ "([^"]+)"/gu)].flatMap(([, exemplo]) => frases(exemplo!).map((frase) => [frase, "as instruções"])));
  return respostas.flatMap(([id, texto]) => {
    const achadas = [];
    // No luto ou com a renda por pagar, oferecer ajuda é o que se espera dele.
    if (FECHOS.test(texto) && !CONVERSAS.some((uma) => uma.id === id && uma.serio)) achadas.push("fecha a oferecer ajuda");
    if (INVENTADO.test(texto)) achadas.push("diz que verificou o que não verificou");
    if (/\bvocê\b/iu.test(texto)) achadas.push("trata por você");
    // "O senhor quer" faz de sujeito e pode ser preciso mais do que uma vez. O que cansa é o chamamento.
    if ((texto.match(/, senhor\b/giu) ?? []).length > 1) achadas.push("senhor mais de uma vez");
    for (const frase of frases(texto)) {
      if (vistas.has(frase)) achadas.push(`repete uma frase de ${vistas.get(frase)}: ${frase}`);
      else vistas.set(frase, id);
    }
    return achadas.map((uma) => `${id}: ${uma}`);
  });
}
