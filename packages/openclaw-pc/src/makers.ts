import makers from "../data/fabricantes.json" with { type: "json" };

let known: Map<string, string> | undefined;

/** O próprio aparelho inventou este endereço, como fazem os telemóveis: não diz quem o fabricou. */
export const isPrivate = (mac: string): boolean => (parseInt(mac.slice(0, 2), 16) & 2) !== 0;

/** Quem fabricou a placa de rede, pela lista pública do IEEE. Só se abre quando é precisa. */
export function makerOf(mac: string): string | undefined {
  if (isPrivate(mac)) return undefined;
  if (!known) {
    known = new Map();
    for (const line of makers) {
      const [name, prefixes] = line.split("\t") as [string, string];
      for (let i = 0; i < prefixes.length; i += 6) known.set(prefixes.slice(i, i + 6), name);
    }
  }
  return known.get(mac.replaceAll(":", "").slice(0, 6));
}
