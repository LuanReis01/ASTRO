import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Approvals } from "./Approvals.tsx";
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

export function Conversation({ store, state }: { store: Store; state: State }) {
  const { entries, outgoing, run, approvals, loading, older, problem, current, link } = state;
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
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
  }, [entries, outgoing, run, approvals, problem]);

  // O teclado do telemóvel encolhe a caixa: continua no fim.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(() => { if (following.current) box.scrollTop = box.scrollHeight; });
    observer.observe(box);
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
      onScroll={({ currentTarget: box }) => { following.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END; }}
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
          {entries.map((entry) => <Message key={entry.id} entry={entry} />)}
          {outgoing.map(({ id, text, failed }) => (
            <Said key={id}>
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
        <Approvals approvals={approvals} onAnswer={(id, decision) => void store.answer(id, decision)} />
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
    </div>
  );
}

const Said = ({ children }: { children: ReactNode }) => <article className="said" aria-label="Você">{children}</article>;

const Message = memo(({ entry }: { entry: Entry }) => {
  if (entry.role === "divider") return <p className="divider">{entry.text}</p>;
  const notes = [
    entry.attachments > 0 && "Esta mensagem tem um anexo que esta página ainda não mostra.",
    entry.truncated && "Mensagem longa demais: só aparece uma parte.",
    entry.failed && "A resposta falhou aqui.",
    entry.stopped && "Resposta interrompida.",
  ].filter((note) => note !== false && note !== undefined);
  const footer = notes.map((note) => <span key={note} className="note">{note}</span>);
  return entry.role === "user"
    ? <Said>{entry.text}{footer}</Said>
    : <article className="reply" aria-label="ASTRO"><Rich text={entry.text} />{footer}</article>;
});
