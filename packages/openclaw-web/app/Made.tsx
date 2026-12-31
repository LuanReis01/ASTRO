import { useEffect, useState } from "react";
import type { Doc } from "./files.ts";
import { byTurn, draftsByTurn } from "./made-by.ts";
import { Message } from "./Message.tsx";
import { Rich } from "./Rich.tsx";
import type { State, Store } from "./store.ts";

/** No telemóvel partilha-se: guarda-se nos Ficheiros, abre-se no Excel ou imprime-se. Um download na app do ecrã principal abria uma vista sem saída. */
export const touch = () => matchMedia("(pointer: coarse)").matches;
const TYPES = { word: "Word", excel: "Excel", pdf: "PDF", photo: "" } as const;
/** Com a conversa fechada, um documento fica à vista este tempo. */
const FRESH_MS = 15 * 60_000;

export function save(file: File): void {
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}

/** Um documento que o ASTRO fez: ver aqui mesmo, baixar ou partilhar. */
export function Made({ store, doc, onClose }: { store: Store; doc: Doc; onClose?: () => void }) {
  const [file, setFile] = useState<File>();
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string>();
  const shares = touch();

  // O iPhone só deixa partilhar logo a seguir ao toque, por isso o ficheiro já tem de cá estar.
  useEffect(() => {
    if (!shares) return;
    let here = true;
    store.file(doc).then((found) => { if (here) setFile(found); }, () => { if (here) setProblem("Este arquivo já não está disponível."); });
    return () => { here = false; };
  }, [store, doc.id, shares]);

  const take = async () => {
    setProblem(undefined);
    try {
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else save(file ?? await store.file(doc));
    } catch (error) {
      // Fechar a janela de partilha não é um erro.
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error(error);
      setProblem("Não consegui abrir este arquivo. Tente de novo.");
    }
  };
  const look = async () => {
    setProblem(undefined);
    if (open) return setOpen(false);
    try {
      if (text === undefined) setText(await store.contents(doc.id));
      setOpen(true);
    } catch (error) {
      console.error(error);
      setProblem("Este arquivo já não está disponível.");
    }
  };

  const version = doc.made!.version;
  return (
    <section className="made" aria-label={`Documento: ${doc.name}`}>
      <div className="title">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6v18h12V7zM14 3v4h4" />{doc.kind === "excel" ? <path d="M9 11h6v6H9zM12 11v6M9 14h6" /> : <path d="M9 12h6M9 16h6" />}</svg>
        <span className="name">{doc.name}</span>
        <span className="quiet">{TYPES[doc.kind]}{version > 1 && `, versão ${version}`}</span>
        {onClose && (
          <button className="icon" aria-label="Fechar" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
          </button>
        )}
      </div>
      {open && text !== undefined && <div className="paper"><Rich text={text} /></div>}
      <div className="choices">
        <button className="primary" disabled={shares && !file} onClick={() => void take()}>{shares ? "Abrir ou compartilhar" : "Baixar"}</button>
        <button aria-expanded={open} onClick={() => void look()}>{open ? "Fechar" : "Ver aqui"}</button>
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}

/** Quem falou sem abrir a conversa também recebe o documento ou a mensagem por enviar. */
export function FreshlyMade({ store, state: { entries, documents, drafts } }: { store: Store; state: State }) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const last = entries.at(-1);
  const docs = (last ? byTurn(entries, documents).get(last.id) ?? [] : []).filter(({ id, made }) => !closed.has(id) && Date.now() - made!.at < FRESH_MS);
  const messages = (last ? draftsByTurn(entries, drafts).get(last.id) ?? [] : []).filter(({ id, at }) => !closed.has(id) && Date.now() - at < FRESH_MS);
  if (!docs.length && !messages.length) return null;
  const close = (id: string) => setClosed(new Set([...closed, id]));
  return (
    <div className="needs">
      {docs.map((doc) => <Made key={doc.id} store={store} doc={doc} onClose={() => close(doc.id)} />)}
      {messages.map((draft) => <Message key={draft.id} draft={draft} onClose={() => close(draft.id)} />)}
    </div>
  );
}
