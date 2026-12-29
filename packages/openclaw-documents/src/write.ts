import { keepUndo } from "@astro/policy";
import { makeFile, type MadeFormat } from "./make.ts";
import { TOOL, WRITE } from "./name.ts";
import { cleanName, type Shelf } from "./shelf.ts";

/** Uns 10 000 tokens: o mesmo que se lê de uma vez. */
const MAX_LETTERS = 30_000;
const MOST_NAMED = 8;

interface Change { readonly find: string; readonly replace: string }
interface Wish { readonly document?: string; readonly format?: MadeFormat; readonly name?: string; readonly content?: string; readonly changes?: readonly Change[] }
interface Session {
  readonly sessionKey: string;
  readonly runId?: string | undefined;
  /** Lança se a chamada já não for válida. */
  readonly assertCurrent: () => void;
  /** Uma linha para o registo da VM, sem o nome nem o texto. */
  readonly note?: (line: string) => void;
}

/** Troca só o que mudou: reescrever o documento todo gastava o plano da pessoa e arriscava mudar o resto. */
export function applyChanges(source: string, changes: readonly Change[]): string {
  return changes.reduce((text, { find, replace }) => {
    const parts = text.split(find);
    if (find === "" || parts.length === 1) throw new Error(`Não encontrei "${find.slice(0, 80)}" no documento. Leia-o com ${TOOL} e copie o texto tal como está.`);
    if (parts.length > 2) throw new Error(`"${find.slice(0, 80)}" aparece ${parts.length - 1} vezes. Copie um pedaço maior, que só apareça uma vez.`);
    return parts.join(replace);
  }, source);
}

export function createWriter(shelf: Shelf, { sessionKey, runId, assertCurrent, note }: Session) {
  return {
    name: WRITE,
    label: "Fazer um documento",
    description: "Cria um documento Word, Excel ou PDF, ou muda um que você já fez. O arquivo aparece na página para a pessoa ver, baixar ou compartilhar. Escreva em Markdown. "
      + "Numa tabela, uma célula que começa por = é uma conta, feita por você em qualquer formato: =B*C usa a própria linha, =SUM() soma a coluna acima, e também AVERAGE, MIN, MAX, COUNT, ROUND, IF, SUMIF, COUNTIF, IFERROR. A linha 1 é a dos títulos. "
      + "Escreva valores como 12,50 €, 15% e 31/12/2026. No Excel, cada tabela é uma folha, com o nome do título acima; outra folha chama-se com 'Nome'!B2.",
    parameters: {
      type: "object", additionalProperties: false,
      properties: {
        document: { type: "string", description: "Só para mudar um que já existe: o id ou parte do nome" },
        format: { type: "string", enum: ["word", "excel", "pdf"], description: "Texto que a pessoa pode editar: word. Tabelas e contas: excel. Pronto a imprimir ou enviar: pdf" },
        name: { type: "string", description: "Nome do arquivo, sem extensão: \"Despesas de dezembro\"" },
        content: { type: "string", description: "O documento inteiro, em Markdown. Para uma mudança pequena, use changes" },
        changes: {
          type: "array", minItems: 1, maxItems: 40, description: "Trocas num documento que já existe",
          items: { type: "object", additionalProperties: false, required: ["find", "replace"], properties: { find: { type: "string", description: "Texto exato, que só apareça uma vez" }, replace: { type: "string" } } },
        },
      },
    },
    catalogMode: "direct-only" as const,
    async execute(_toolCallId: string, params: unknown, signal?: AbortSignal) {
      assertCurrent();
      const wish = params as Wish;
      const before = wish.document === undefined ? undefined : shelf.findMade(wish.document);
      if (wish.document !== undefined && !before) {
        const known = shelf.made().slice(0, MOST_NAMED).map(({ id, name }) => `${name} (${id})`).join("; ");
        throw new Error(`Não fiz nenhum documento assim. ${known ? `Os mais recentes: ${known}.` : "Ainda não fiz nenhum."} Um que a pessoa enviou não se muda: faça um novo.`);
      }
      const format = wish.format ?? before?.kind as MadeFormat | undefined;
      const title = wish.name?.trim() || before?.name.replace(/\.\w+$/, "");
      if (!format || !title) throw new Error("Falta dizer format e name.");
      if (wish.content !== undefined && wish.changes) throw new Error("Use content ou changes, e não os dois.");
      const source = wish.content ?? (before ? applyChanges(await shelf.source(before.id), wish.changes ?? []) : "");
      if (!source.trim()) throw new Error("Falta content, com o documento em Markdown.");
      if (source.length > MAX_LETTERS) throw new Error(`O documento tem ${source.length} letras e o máximo é ${MAX_LETTERS}. Divida-o em dois.`);
      const start = performance.now();
      const made = await makeFile({ format, title: cleanName(title), source }, signal);
      if (!made.ok) throw new Error(made.reason);
      signal?.throwIfAborted();
      assertCurrent();
      // Noutro formato é outro documento, e ficam os dois.
      const previous = before?.kind === format ? before : undefined;
      const doc = shelf.addMade({ title, format, bytes: made.bytes, source, shown: made.shown, sessionKey, runId, previous });
      keepUndo({ kind: "documents", runId, free: true, what: previous ? `mudar o documento "${doc.name}"` : `criar o documento "${doc.name}"`, undo: async () => shelf.undo(doc.id) });
      // O que o modelo teve de escrever é o que gasta: a diferença entre refazer e mudar vê-se aqui.
      note?.(`documento ${previous ? "mudado" : "feito"}: ${format}, ${JSON.stringify(wish).length} letras escritas, ${doc.size} bytes, ${Math.round(performance.now() - start)} ms`);
      const details = { document: doc.id, name: doc.name, ...(previous && { version: doc.made!.version }), ...(Object.keys(made.totals).length && { results: made.totals }) };
      return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
    },
  };
}
