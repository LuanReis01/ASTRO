import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Approvals } from "./Approvals.tsx";
import { Sent } from "./Documents.tsx";
import type { Doc } from "./files.ts";
import { HomeLinkCard } from "./HomeLink.tsx";
import { Mark } from "./Logo.tsx";
import type { State, Store } from "./store.ts";
import type { Entry } from "./transcript.ts";

/** A esta distância do fim, considera-se que a pessoa está a acompanhar a resposta. */
const NEAR_END = 80;

const COMPONENTS: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  // Uma imagem de fora podia levar dados da conversa no endereço, por isso só se mostra a ligação.
  img: ({ src, alt }) => <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer">{alt || "imagem"}</a>,
  table: ({ children }) => <div className="wide"><table>{children}</table></div>,
};

const Rich = memo(({ text }: { text: string }) => (
  <div className="rich"><Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>{text}</Markdown></div>
));

/** Sem `cards`, os pedidos à pessoa estão a ser mostrados noutro sítio. */
export function Conversation({ store, state, cards }: { store: Store; state: State; cards: boolean }) {
  const { entries, outgoing, run, approvals, loading, older, problem, current, link, documents, homeLink, safety } = state;
  const sent = useMemo(() => {
    const bySend = new Map<string, Doc[]>();
    for (const doc of documents) if (doc.sendId) bySend.set(doc.sendId, [...bySend.get(doc.sendId) ?? [], doc]);
    return bySend;
  }, [documents]);
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const heightBefore = useRef<number>(undefined);
  const [readingOlder, setReadingOlder] = useState(false);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    if (heightBefore.current !== undefined) {
      // Entraram mensagens antigas por cima: o que se estava a ler fica no mesmo sítio.
      box.scrollTop += box.scrollHeight - heightBefore.current;
      heightBefore.current = undefined;
    } else if (following.current) box.scrollTop = box.scrollHeight;
  }, [entries, outgoing, run, approvals, homeLink, problem]);

  // O teclado do telemóvel encolhe a caixa e uma foto cresce ao carregar: continua no fim.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(() => { if (following.current) box.scrollTop = box.scrollHeight; });
    observer.observe(box);
    observer.observe(box.firstElementChild!);
    return () => observer.disconnect();
  }, []);

  const readOlder = async () => {
    setReadingOlder(true);
    heightBefore.current = scroller.current?.scrollHeight;
    await store.readOlder();
    setReadingOlder(false);
  };

  const empty = !loading && !entries.length && !outgoing.length && !run;
  return (
    <div
      ref={scroller}
      className="scroller"
      onScroll={({ currentTarget: box }) => {
        // Só deixa de seguir quando a pessoa sobe. Longe do fim sem subir foi a conversa que cresceu.
        if (box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END) following.current = true;
        else if (box.scrollTop < lastTop.current) following.current = false;
        lastTop.current = box.scrollTop;
      }}
    >
      <div className="thread">
        {older !== undefined && (
          <button className="older" disabled={readingOlder} onClick={() => void readOlder()}>
            {readingOlder ? "Carregando…" : "Mostrar mensagens anteriores"}
          </button>
        )}
        {loading && link.kind !== "offline" && <p className="quiet" role="status">Carregando a conversa…</p>}
        {empty && !current && (
          <div className="welcome">
            <Mark />
            <h2>No que posso ajudar?</h2>
            <p>O que você contar aqui continua disponível nos seus outros dispositivos.</p>
          </div>
        )}
        <div role="log" aria-label="Mensagens">
          {entries.map((entry) => <Message key={entry.id} entry={entry} store={store} docs={entry.sendId === undefined ? undefined : sent.get(entry.sendId)} />)}
          {outgoing.map(({ id, text, docs, failed }) => (
            <Said key={id}>
              <Sent store={store} docs={docs} />
              {text}
              {failed && (
                <span className="undelivered" role="alert">
                  Não foi possível enviar.
                  <button onClick={() => void store.retry(id)}>Tentar de novo</button>
                  <button onClick={() => store.discard(id)}>Descartar</button>
                </span>
              )}
            </Said>
          ))}
        </div>
        {run && (run.text ? <article className="reply live"><Rich text={run.text} /></article> : <p className="thinking" role="status">Pensando…</p>)}
        {!run && outgoing.some((o) => !o.failed) && <p className="thinking" role="status">Enviando…</p>}
        {cards && <Approvals approvals={approvals} store={store} pin={safety?.pin ?? true} />}
        {cards && homeLink && <HomeLinkCard link={homeLink} onAnswer={(input) => void store.answerHomeLink(input)} onClose={() => store.closeHomeLink()} />}
        {cards && problem && <p className="problem" role="alert">{problem}</p>}
      </div>
    </div>
  );
}

const Said = ({ children }: { children: ReactNode }) => <article className="said" aria-label="Você">{children}</article>;

const Message = memo(({ entry, store, docs = [] }: { entry: Entry; store: Store; docs?: readonly Doc[] | undefined }) => {
  if (entry.role === "divider") return <p className="divider">{entry.text}</p>;
  const notes = [
    entry.attachments > 0 && "Esta mensagem tem um anexo que esta página ainda não mostra.",
    entry.truncated && "Mensagem longa demais: só aparece uma parte.",
    entry.failed && "A resposta falhou aqui.",
    entry.stopped && "Resposta interrompida.",
  ].filter((note) => note !== false && note !== undefined);
  const footer = notes.map((note) => <span key={note} className="note">{note}</span>);
  return entry.role === "user"
    ? <Said><Sent store={store} docs={docs} />{entry.text}{footer}</Said>
    : <article className="reply" aria-label="ASTRO"><Rich text={entry.text} />{footer}</article>;
});
