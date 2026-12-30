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

export interface Documents {
  list(sessionKey: string): readonly DocumentInfo[];
  read(sessionKey: string, id: string, range: Range, signal?: AbortSignal): Promise<Reading | undefined>;
  /** Este pedido trouxe documentos novos? */
  isNew(runId: string): boolean;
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
