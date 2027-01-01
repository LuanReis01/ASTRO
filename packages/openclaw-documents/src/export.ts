import type { TextFile } from "@astro/memory/own";
import type { VaultFile } from "@astro/openclaw-notes/bridge";
import { toEntries } from "@astro/openclaw-web/transcript";
import JSZip from "jszip";
import type { Shelf, Stored } from "./shelf.ts";

type Dispatch = <T>(method: string, params: object) => Promise<T>;
interface Row { readonly key: string; readonly displayName?: string; readonly derivedTitle?: string; readonly isMain?: boolean; readonly updatedAt?: number }
interface Page { readonly messages: unknown; readonly hasMore?: boolean; readonly nextOffset?: number | null }

const PAGE = 200;
const MOST_TALKS = 500;
const MOST_PAGES = 200;
/** Os documentos vão todos à memória do servidor ao mesmo tempo. */
const MOST_BYTES = 200 * 1024 * 1024;

const clean = (name: string) => name.normalize("NFC").replace(/[<>:"/\\|?*\p{C}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/^[. ]+|[. ]+$/g, "") || "sem nome";

/** As conversas que a página mostra, em texto. */
export async function readTalks(dispatch: Dispatch, zone: string): Promise<TextFile[]> {
  const { sessions } = await dispatch<{ sessions: Row[] }>("sessions.list", {
    limit: MOST_TALKS, sortBy: "lastInteractionAt", includeDerivedTitles: true, excludeCron: true, excludeSubagents: true, excludeSystem: true,
  });
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  const files: TextFile[] = [];
  for (const [at, { key, displayName, derivedTitle, isMain, updatedAt }] of sessions.entries()) {
    const pages: string[] = [];
    let offset: number | undefined;
    for (let n = 0; n < MOST_PAGES; n++) {
      const page = await dispatch<Page>("chat.history", { sessionKey: key, limit: PAGE, ...(offset !== undefined && { offset }) });
      pages.unshift(toEntries(page.messages).map(({ role, text }) => role === "divider" ? `_${text}_` : `**${role === "user" ? "Você" : "ASTRO"}:** ${text}`).join("\n\n"));
      if (!page.hasMore || typeof page.nextOffset !== "number") break;
      offset = page.nextOffset;
    }
    const text = pages.filter((page) => page !== "").join("\n\n");
    if (!text) continue;
    const title = isMain ? "Conversa principal" : displayName ?? derivedTitle ?? "Conversa sem título";
    files.push({ path: `${updatedAt ? `${day.format(updatedAt)} ` : ""}${clean(title)} (${at + 1}).md`, text: `# ${title}\n\n${text}\n` });
  }
  return files;
}

export interface Everything { readonly files: readonly TextFile[]; readonly data: Readonly<Record<string, readonly unknown[]>>; readonly talks: readonly TextFile[]; readonly notes: readonly VaultFile[] }

/** Tudo num ficheiro .zip, que abre em qualquer sistema. */
export async function pack({ files, data, talks, notes }: Everything, shelf: Pick<Shelf, "all" | "bytes">): Promise<Buffer> {
  const zip = new JSZip();
  const small = { compression: "DEFLATE" as const };
  for (const { path, text } of files) zip.file(`Memória/${path}`, text, small);
  for (const { path, text } of talks) zip.file(`Conversas/${path}`, text, small);
  for (const [table, rows] of Object.entries(data)) if (rows.length) zip.file(`Dados/${table}.json`, JSON.stringify(rows, null, 2), small);
  const left: string[] = [];
  let room = MOST_BYTES;
  // As notas primeiro: são o que a pessoa escreveu.
  for (const { path, size, bytes } of notes) {
    const own = size > room ? undefined : await bytes().catch(() => undefined);
    if (!own) { left.push(`Notas/${path}`); continue; }
    room -= size;
    zip.file(`Notas/${path}`, own, small);
  }
  for (const doc of shelf.all()) {
    if (doc.size > room) { left.push(doc.name); continue; }
    const bytes = await shelf.bytes(doc.id).catch(() => undefined);
    if (!bytes) { left.push(doc.name); continue; }
    room -= doc.size;
    const dot = doc.name.lastIndexOf(".");
    // O número evita que dois com o mesmo nome se apaguem um ao outro.
    zip.file(`Documentos/${clean(dot > 0 ? doc.name.slice(0, dot) : doc.name)} ${doc.id}${dot > 0 ? doc.name.slice(dot) : ""}`, bytes);
  }
  zip.file("LEIA-ME.txt", [
    "O que o ASTRO guarda sobre você.", "",
    "Memória: o que sabe e o que lhe ensinou, em texto. A pasta abre no Obsidian ou em qualquer editor.",
    "Notas: o seu cofre do Obsidian, tal como está.",
    "Conversas: o que se disse, por conversa.",
    "Documentos: os que você enviou e os que o ASTRO fez.",
    "Dados: os mesmos dados, e mais alguns, como estão na base de dados.", "",
    "Não vão aqui o seu e-mail, o calendário e os aparelhos da casa, que estão nas suas contas, nem senhas ou chaves.",
    ...left.length ? ["", `Não couberam ${left.length} arquivos. Os documentos baixam-se na conversa e as notas estão no Obsidian:`, ...left.map((name) => `- ${name}`)] : [], "",
  ].join("\r\n"), small);
  return zip.generateAsync({ type: "nodebuffer" });
}
