/** Um ficheiro do Office é um zip com peças em XML, ligadas umas às outras por ficheiros .rels. */
import { posix } from "node:path";
import JSZip from "jszip";
import { walk } from "./xml.ts";

/** Um zip pequeno pode crescer sem fim ao abrir. Isto chega para uma planilha com um milhão de células. */
const MAX_OPEN = 80 * 1024 * 1024;
export class TooBig extends Error {}

export interface Link { readonly id: string; readonly type: string; readonly target: string }
export interface Package {
  readonly kind: "word" | "excel" | undefined;
  readonly main: string;
  /** O que diz uma peça, ou nada se não existir. */
  part(path: string): Promise<string | undefined>;
  /** As peças a que esta se liga. */
  links(path: string): Promise<Link[]>;
}

/** Conta o que sai do zip, e não o tamanho que ele diz ter. */
function unzip(entry: JSZip.JSZipObject, budget: { left: number }): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    const stream = entry.nodeStream("nodebuffer") as NodeJS.ReadableStream & { destroy?(): void };
    stream.on("data", (chunk: Buffer) => {
      budget.left -= chunk.length;
      if (budget.left < 0) { stream.pause(); fail(new TooBig()); return; }
      chunks.push(chunk);
    });
    stream.on("error", fail);
    stream.on("end", () => ok(Buffer.concat(chunks)));
  });
}

export async function openPackage(bytes: Uint8Array): Promise<Package> {
  const zip = await JSZip.loadAsync(bytes);
  const budget = { left: MAX_OPEN };
  const part = async (path: string) => {
    const entry = zip.file(path);
    if (!entry) return undefined;
    const raw = await unzip(entry, budget);
    return new TextDecoder(raw[0] === 0xff && raw[1] === 0xfe ? "utf-16le" : raw[0] === 0xfe && raw[1] === 0xff ? "utf-16be" : "utf-8").decode(raw);
  };
  const links = async (path: string) => {
    const found: Link[] = [];
    const dir = posix.dirname(path);
    const xml = await part(posix.join(dir, "_rels", `${posix.basename(path)}.rels`));
    if (xml) {
      walk(xml, {
        open(name, attribute) {
          const [id, type, target] = [attribute("Id"), attribute("Type"), attribute("Target")];
          // O que está fora do ficheiro nunca se abre.
          if (name !== "Relationship" || !id || !type || !target || attribute("TargetMode") === "External") return;
          found.push({ id, type: type.slice(type.lastIndexOf("/") + 1), target: target.startsWith("/") ? target.slice(1) : posix.join(dir, target) });
        },
        close() {}, text() {},
      });
    }
    return found;
  };
  const main = (await links("")).find(({ type }) => type === "officeDocument")?.target ?? "";
  const types = await part("[Content_Types].xml") ?? "";
  let kind: Package["kind"];
  walk(types, {
    open(name, attribute) {
      if (name !== "Override" || attribute("PartName") !== `/${main}`) return;
      const type = attribute("ContentType") ?? "";
      if (/word/i.test(type)) kind = "word";
      else if (/spreadsheetml|ms-excel\.(?:sheet|template)\.macro/i.test(type)) kind = "excel";
    },
    close() {}, text() {},
  });
  return { kind, main, part, links };
}
