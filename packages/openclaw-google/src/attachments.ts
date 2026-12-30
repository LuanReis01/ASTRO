import { byWords, labelOf, type Find, type Kept } from "@astro/openclaw-documents/bridge";
import { MAX_ATTACHED } from "./mail.ts";

const MOST = 5;

/** Troca o que o modelo escreveu pelo documento verdadeiro, ou explica o que falta, antes de se pedir autorização. */
export function attachable(params: Readonly<Record<string, unknown>>, find: Find): { params?: Record<string, unknown>; wrong?: string } | undefined {
  const list = params["attachments"];
  if (!Array.isArray(list) || !list.length) return undefined;
  if (list.length > MOST) return { wrong: `Um e-mail leva no máximo ${MOST} anexos, e nada foi enviado.` };
  const docs = new Map<string, Kept>();
  for (const one of list) {
    if (typeof one !== "string") return undefined;
    const doc = byWords(one, find);
    if (!doc) return { wrong: `Não encontro o documento "${one.slice(0, 100)}", e nada foi enviado. Só dá para anexar o que a pessoa enviou nesta conversa, um anexo ou arquivo que você abriu nela, ou um documento que você fez. Use o id ou o nome.` };
    docs.set(doc.id, doc);
  }
  if ([...docs.values()].reduce((total, { size }) => total + size, 0) > MAX_ATTACHED) return { wrong: "Os anexos passam dos 18 MB que cabem num e-mail, e nada foi enviado. Diga isso à pessoa." };
  const next = [...docs.values()].map(labelOf);
  return next.length === list.length && next.every((one, at) => one === list[at]) ? undefined : { params: { ...params, attachments: next } };
}
