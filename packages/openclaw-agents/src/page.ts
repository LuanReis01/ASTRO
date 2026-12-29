/** Partes de uma página que não são o que lá se foi ler. */
const SKIPPED = new Set(["head", "script", "style", "noscript", "template", "svg", "iframe", "nav", "footer", "aside"]);
const BREAKS = /^(?:p|div|br|li|tr|h[1-6]|section|article|table|ul|ol|dt|dd|blockquote|pre)$/;

const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", euro: "€", ndash: "–", mdash: "—", hellip: "…" };
const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return NAMED[name.toLowerCase()] ?? all;
  const point = dec ? Number(dec) : Number.parseInt(hex!, 16);
  return point <= 0x10ffff ? String.fromCodePoint(point) : " ";
});

/** O texto que uma pessoa leria, com os endereços ao lado das ligações, numa só passagem. */
export function pageText(html: string, base: string): string {
  // Só ASCII: outras letras podiam mudar de tamanho e desacertar as posições.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const title = /<title[^>]{0,200}>([^<]{1,300})/.exec(html.slice(0, 200_000))?.[1];
  const out: string[] = title ? [decode(title), "\n"] : [];
  let link: string | undefined;
  /** As que nunca se fecham: procurá-las outra vez a cada etiqueta prendia o ASTRO numa página torta. */
  const unclosed = new Set<string>();
  for (let at = 0; ;) {
    const open = html.indexOf("<", at);
    out.push(decode(html.slice(at, open < 0 ? undefined : open).replace(/\s+/g, " ")));
    if (open < 0) break;
    const comment = html.startsWith("<!--", open);
    const close = html.indexOf(comment ? "-->" : ">", open);
    if (close < 0) break;
    at = close + (comment ? 3 : 1);
    if (comment) continue;
    const [, slash, name = ""] = /^<(\/?)([a-z][a-z0-9]*)/.exec(lower.slice(open, open + 20)) ?? [];
    if (!slash && SKIPPED.has(name) && !unclosed.has(name)) {
      const end = lower.indexOf(`</${name}`, at);
      if (end >= 0) at = end;
      else unclosed.add(name);
    } else if (name === "a") {
      if (link) out.push(` (${link})`);
      const href = slash ? undefined : /\shref\s*=\s*(?:"([^"]{1,2000})"|'([^']{1,2000})')/i.exec(html.slice(open, close));
      const target = decode(href?.[1] ?? href?.[2] ?? "");
      link = target && URL.canParse(target, base) && /^https?:/.test(new URL(target, base).href) ? new URL(target, base).href : undefined;
    } else if (BREAKS.test(name)) out.push("\n");
  }
  return out.join("").replace(/[ \t]+/g, " ").replace(/ ?\n[ \n]*/g, "\n").trim();
}
