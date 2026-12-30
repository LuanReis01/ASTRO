import type { Kept } from "@astro/openclaw-documents/bridge";
import { MAX_ATTACHED } from "./mail.ts";

const EXACT = / \[([0-9a-f]{12})\]$/;
const MOST = 5;

/** `exact`: esta versão e mais nenhuma. Sem isso, um nome ou a versão antiga levam à última. */
export type Find = (wanted: string, exact: boolean) => Kept | undefined;

/** O que a pessoa vê e autoriza: o nome, e o número daquela versão, para não sair outra. */
export const labelOf = ({ name, id }: Kept) => `${name} [${id}]`;
export const byLabel = (label: string, find: Find): Kept | undefined => {
  const id = EXACT.exec(label)?.[1];
  return id === undefined ? undefined : find(id, true);
};

/** Troca o que o modelo escreveu pelo documento verdadeiro, ou explica o que falta, antes de se pedir autorização. */
export function attachable(params: Readonly<Record<string, unknown>>, find: Find): { params?: Record<string, unknown>; wrong?: string } | undefined {
  const list = params["attachments"];
  if (!Array.isArray(list) || !list.length) return undefined;
  if (list.length > MOST) return { wrong: `Um e-mail leva no máximo ${MOST} anexos, e nada foi enviado.` };
  const docs = new Map<string, Kept>();
  for (const one of list) {
    if (typeof one !== "string") return undefined;
    const doc = EXACT.test(one) ? byLabel(one, find) : find(one, false);
    if (!doc) return { wrong: `Não encontro o documento "${one.slice(0, 100)}", e nada foi enviado. Só dá para anexar o que a pessoa enviou nesta conversa, um anexo ou arquivo que você abriu nela, ou um documento que você fez. Use o id ou o nome.` };
    docs.set(doc.id, doc);
  }
  if ([...docs.values()].reduce((total, { size }) => total + size, 0) > MAX_ATTACHED) return { wrong: "Os anexos passam dos 18 MB que cabem num e-mail, e nada foi enviado. Diga isso à pessoa." };
  const next = [...docs.values()].map(labelOf);
  return next.length === list.length && next.every((one, at) => one === list[at]) ? undefined : { params: { ...params, attachments: next } };
}
