/** Lê XML por ordem, sem montar a árvore. Entidades próprias e DOCTYPE ficam por ler: não servem para nada num ficheiro do Office. */
export interface Handler {
  open(name: string, attribute: (name: string) => string | undefined): void;
  close(name: string): void;
  text(text: string): void;
}

const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decode(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) return NAMED[name] ?? whole;
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** O nome sem o prefixo: "w:p" e "p" são o mesmo elemento. */
const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** Onde acaba a etiqueta. Um valor entre aspas pode ter ">". */
function endOf(xml: string, from: number): number {
  let quote = "";
  for (let i = from; i < xml.length; i++) {
    const sign = xml[i]!;
    if (quote) { if (sign === quote) quote = ""; } else if (sign === '"' || sign === "'") quote = sign;
    else if (sign === ">") return i;
  }
  throw new Error("XML incompleto");
}

const after = (xml: string, mark: string, from: number) => {
  const at = xml.indexOf(mark, from);
  if (at < 0) throw new Error("XML incompleto");
  return at;
};

export function walk(xml: string, handler: Handler): void {
  let [at, depth] = [0, 0];
  while (at < xml.length) {
    const start = xml.indexOf("<", at);
    if (start < 0) break;
    if (start > at) handler.text(decode(xml.slice(at, start)));
    if (xml.startsWith("<!--", start)) { at = after(xml, "-->", start) + 3; continue; }
    if (xml.startsWith("<![CDATA[", start)) {
      const end = after(xml, "]]>", start);
      handler.text(xml.slice(start + 9, end));
      at = end + 3;
      continue;
    }
    const end = endOf(xml, start + 1);
    at = end + 1;
    if (xml[start + 1] === "?" || xml[start + 1] === "!") continue;
    if (xml[start + 1] === "/") { depth -= 1; handler.close(local(xml.slice(start + 2, end).trim())); continue; }
    const alone = xml[end - 1] === "/";
    const tag = xml.slice(start + 1, alone ? end - 1 : end);
    const space = tag.search(/\s/);
    const name = local(space < 0 ? tag : tag.slice(0, space));
    handler.open(name, (wanted) => {
      if (space < 0) return undefined;
      for (const [, key, double, single] of tag.slice(space).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        if (key === wanted || local(key!) === wanted) return decode(double ?? single ?? "");
      }
      return undefined;
    });
    if (alone) handler.close(name);
    else depth += 1;
  }
  // Mais vale dizer que está estragado do que mostrar meio documento.
  if (depth !== 0) throw new Error("XML incompleto");
}
