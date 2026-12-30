/** Palavras que aparecem em qualquer pedido e não dizem do que se trata. */
const DULL = new Set("para pelo pela pelos pelas com uma umas uns dos das nos nas por sobre aos seu sua ele ela isso este esta novo nova novos novas funcao funcionalidade opcao recurso capacidade astro poder consigo conseguir fazer quero passar tambem ver veja mostrar mostre mostra exibir visualizar visualizacao acessar acesso adicionar adicione implementar implemente".split(" "));

/** As palavras de que é feito um pedido, sem acentos nem terminações: "câmera" e "câmeras" são a mesma. */
export const stems = (text: string) => new Set((text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
  .filter((word) => !DULL.has(word)).map((word) => word.slice(0, 5)));

/** Dois títulos parecem do mesmo pedido. O modelo dá um nome diferente de cada vez que o ouve. */
export function alike(a: string, b: string): boolean {
  const [one, other] = [stems(a), stems(b)];
  const least = Math.min(one.size, other.size);
  return least > 0 && [...one].filter((stem) => other.has(stem)).length / least >= 0.6;
}

/** Das últimas mensagens dele, a de agora e as que falam do mesmo: as outras não têm de sair da VM. */
export function aboutIt(said: readonly string[], title: string): string[] {
  const wanted = stems(title);
  return said.filter((message, at) => message && (at === said.length - 1 || [...stems(message)].some((stem) => wanted.has(stem))));
}
