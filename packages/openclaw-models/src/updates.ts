/**
 * Numa conversa já aberta, o OpenClaw mantém as instruções com que ela começou. Quando mudam, junta-lhe uma
 * mensagem destas, com a função da pessoa, só com as partes novas.
 */
const HEADER = "System prompt update. The sections below replace their earlier versions; everything else in the system prompt is unchanged.";
const WHOLE = "Section order changed. The complete current system prompt below replaces all earlier sections and their order.";
const REMOVED = "(removed)";

/** Só no princípio: o mesmo texto no meio de uma mensagem pode vir de um e-mail ou de uma página. */
export const isUpdate = (text: string) => text.startsWith(HEADER);

const sections = (source: string) => source.split(/^(?=## )/m);
const title = (section: string) => /^## .*/.exec(section)?.[0];

/** As instruções com as partes novas no lugar das antigas. */
export function updated(system: string, update: string): string {
  const body = update.slice(HEADER.length).trimStart();
  if (body.startsWith(WHOLE)) return body.slice(WHOLE.length).trimStart();
  let parts = sections(system);
  for (const part of sections(body)) {
    const name = title(part);
    const at = name === undefined ? -1 : parts.findIndex((one) => title(one) === name);
    const fresh = name !== undefined && part.slice(name.length).trim() === REMOVED ? [] : [`${part.trimEnd()}\n`];
    if (at < 0) parts.push(...fresh.map((one) => `\n${one}`));
    else parts = parts.flatMap((one, i) => i === at ? fresh : title(one) === name ? [] : [one]);
  }
  return parts.join("");
}
