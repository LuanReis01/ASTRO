import { useEffect, useState } from "react";
import type { Attached, Doc } from "./files.ts";
import type { Store } from "./store.ts";

/** A foto, tal como foi enviada. Se já foi apagada, fica o nome. */
function Photo({ store, doc }: { store: Store; doc: Doc }) {
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    let here = true;
    store.photo(doc.id).then((found) => { if (here) setAddress(found); }, () => {});
    return () => { here = false; };
  }, [store, doc.id]);
  return address ? <img src={address} alt={doc.name} onError={() => setAddress(undefined)} /> : <span className="name">{doc.name}</span>;
}

const Paper = ({ doc }: { doc: Doc }) => (
  <>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6" /></svg>
    <span className="name">{doc.name}</span>
    <span className="quiet">{doc.kind === "word" ? "Word" : doc.kind === "excel" ? "Planilha" : doc.pages === 1 ? "1 página" : `${doc.pages} páginas`}</span>
  </>
);

/** O que foi com uma mensagem. */
export function Sent({ store, docs }: { store: Store; docs: readonly Doc[] }) {
  if (!docs.length) return null;
  return (
    <ul className="docs" aria-label="Arquivos enviados">
      {docs.map((doc) => <li key={doc.id} className={doc.kind}>{doc.kind === "photo" ? <Photo store={store} doc={doc} /> : <Paper doc={doc} />}</li>)}
    </ul>
  );
}

/** O que vai com a próxima mensagem. */
export function Waiting({ store, attached }: { store: Store; attached: readonly Attached[] }) {
  if (!attached.length) return null;
  return (
    <ul className="docs waiting" aria-label="Arquivos para enviar">
      {attached.map(({ key, name, doc, problem }) => (
        <li key={key} className={doc?.kind ?? "pdf"}>
          {doc?.kind === "photo" ? <Photo store={store} doc={doc} /> : doc ? <Paper doc={doc} /> : <span className="name">{name}</span>}
          {problem ? <span className="problem" role="alert">{problem}</span> : !doc && <span className="quiet" role="status">Enviando…</span>}
          <button className="icon" aria-label={`Tirar ${name}`} onClick={() => store.detach(key)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
          </button>
        </li>
      ))}
    </ul>
  );
}
