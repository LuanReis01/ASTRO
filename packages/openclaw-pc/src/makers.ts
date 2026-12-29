import makers from "../data/fabricantes.json" with { type: "json" };

/** Um fabricante pequeno partilha os primeiros 6 algarismos com outros, e só 7 ou 9 dizem quem é. */
const LENGTHS = [6, 7, 9] as const;
let known: Map<string, string> | undefined;

/** O próprio aparelho inventou este endereço, como fazem os telemóveis: não diz quem o fabricou. */
export const isPrivate = (mac: string): boolean => (parseInt(mac.slice(0, 2), 16) & 2) !== 0;

/** Quem fabricou a placa de rede, pela lista pública do IEEE. Só se abre quando é precisa. */
export function makerOf(mac: string): string | undefined {
  if (isPrivate(mac)) return undefined;
  if (!known) {
    known = new Map();
    // Em cada linha, o nome e os começos de endereço de 6, de 7 e de 9 algarismos, todos seguidos.
    for (const line of makers) {
      const [name, ...lists] = line.split("\t") as [string, ...string[]];
      lists.forEach((prefixes, i) => {
        const size = LENGTHS[i]!;
        for (let at = 0; at < prefixes.length; at += size) known!.set(prefixes.slice(at, at + size), name);
      });
    }
  }
  const digits = mac.replaceAll(":", "");
  for (const size of [9, 7, 6]) {
    const maker = known.get(digits.slice(0, size));
    if (maker) return maker;
  }
  return undefined;
}
