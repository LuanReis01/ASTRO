/**
 * Como outro plugin do ASTRO chega aos documentos de uma conversa. Cada plugin leva a sua cópia
 * deste módulo, por isso o que se oferece fica no processo e não no módulo.
 */
const KEY = Symbol.for("astro.documents");

export interface DocumentInfo {
  readonly id: string;
  readonly name: string;
  readonly kind: "pdf" | "photo" | "word" | "excel";
  /** Uma foto e o que o ASTRO fez têm uma página. Um Word ou uma planilha enviados não têm páginas: são partes. */
  readonly pages: number;
}

export type Part =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly data: string; readonly mimeType: string };

export interface Range {
  readonly from?: number | undefined;
  readonly to?: number | undefined;
  /** Mostra as páginas como imagem, mesmo que tenham texto. */
  readonly asImages?: boolean | undefined;
}

export interface Reading {
  readonly name: string;
  readonly unit: "página" | "parte";
  readonly pages: number;
  readonly from: number;
  /** A última página que coube. */
  readonly to: number;
  readonly parts: readonly Part[];
}

/** Um ficheiro que o ASTRO foi buscar a pedido da pessoa, como o anexo de um e-mail. */
export interface Fetched {
  readonly name: string;
  readonly bytes: Buffer;
  /** De onde veio, sempre igual para o mesmo ficheiro: aberto duas vezes, guarda-se uma. */
  readonly from: string;
}
/** Um documento pronto a sair daqui, tal como está guardado. */
export interface Kept { readonly id: string; readonly name: string; readonly mimeType: string; readonly size: number }

export interface Documents {
  list(sessionKey: string): readonly DocumentInfo[];
  read(sessionKey: string, id: string, range: Range, signal?: AbortSignal): Promise<Reading | undefined>;
  /** Este pedido trouxe documentos novos? */
  isNew(runId: string): boolean;
  /** Põe um ficheiro nesta conversa. `refused` diz ao modelo porque não deu. */
  take(sessionKey: string, file: Fetched): Promise<DocumentInfo | { readonly refused: string }>;
  /** Por id ou nome: um desta conversa, ou um que o ASTRO fez. `exact` não troca uma versão antiga pela última. */
  find(sessionKey: string, wanted: string, exact?: boolean): Kept | undefined;
  bytes(id: string): Promise<Buffer>;
}

const shared = globalThis as { [KEY]?: Documents | undefined };

export function offerDocuments(documents: Documents | undefined): void { shared[KEY] = documents; }

/** Os documentos desta conversa. Nenhum, se o plugin não estiver a correr. */
export function askDocuments(sessionKey: string): readonly DocumentInfo[] { return shared[KEY]?.list(sessionKey) ?? []; }

/** Lê páginas de um documento desta conversa. Nada, se o documento não for dela. */
export async function askDocument(sessionKey: string, id: string, range: Range = {}, signal?: AbortSignal): Promise<Reading | undefined> {
  return shared[KEY]?.read(sessionKey, id, range, signal);
}

export function bringsDocuments(runId: string | undefined): boolean { return runId !== undefined && shared[KEY]?.isNew(runId) === true; }

const running = (): Documents => {
  const documents = shared[KEY];
  if (!documents) throw new Error("Os documentos não estão a funcionar agora.");
  return documents;
};
export const takeDocument: Documents["take"] = async (sessionKey, file) => running().take(sessionKey, file);
export const findDocument: Documents["find"] = (sessionKey, wanted, exact) => running().find(sessionKey, wanted, exact);
export const documentBytes: Documents["bytes"] = async (id) => running().bytes(id);
