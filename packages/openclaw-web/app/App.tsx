import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Alerts } from "./alerts.ts";
import { AlertsSwitch } from "./AlertsSwitch.tsx";
import { Composer } from "./Composer.tsx";
import { Conversation } from "./Conversation.tsx";
import { Logo, Mark } from "./Logo.tsx";
import { Pairing } from "./Pairing.tsx";
import { Safety } from "./Safety.tsx";
import type { Chat, State, Store } from "./store.ts";
import { VoiceBar, VoiceSwitch } from "./VoiceBar.tsx";
import type { Training } from "./voice/training.ts";
import type { Voice } from "./voice/voice.ts";
import { VoiceTraining } from "./VoiceTraining.tsx";
import { when } from "./words.ts";

interface Parts {
  readonly store: Store;
  readonly voice: Voice;
  readonly training: Training;
  readonly alerts: Alerts;
}

export function App(parts: Parts) {
  const { store } = parts;
  const state = useSyncExternalStore(store.watch, store.get);
  const { link } = state;
  if (link.kind === "unpaired" || link.kind === "pairing") return <Pairing link={link} onPair={() => void store.pair()} />;
  if (link.kind === "refused") return <Refused reason={link.reason} />;
  return <Talk {...parts} state={state} />;
}

function Refused({ reason }: { reason: string }) {
  return (
    <main className="gate">
      <Mark />
      <h1>Não consigo ligar ao ASTRO</h1>
      <p>
        {reason === "device"
          ? "Este navegador não deixa guardar a chave que o identifica. Saia da navegação privada ou atualize o navegador."
          : "A página e o servidor não se entenderam. Recarregue a página. Se continuar, veja se o ASTRO foi atualizado por completo."}
      </p>
      <button className="primary" onClick={() => location.reload()}>Recarregar</button>
      {reason !== "device" && <p className="quiet">Motivo indicado pelo servidor: {reason}</p>}
    </main>
  );
}

function Talk({ store, voice, training, alerts, state }: Parts & { state: State }) {
  const [lesson, setLesson] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const { link, chats, current, safety } = state;
  const later = safety?.later.length ?? 0;
  const online = link.kind === "online";
  const title = current ? chats.find((c) => c.key === current)?.title ?? "Conversa" : "Nova conversa";

  // Sem conversa aberta, o ASTRO ocupa o centro.
  const fresh = !current && !state.loading && !state.entries.length && !state.outgoing.length && !state.run;

  const go = (key: string | undefined) => {
    store.open(key);
    setListOpen(false);
  };

  // Fechar a página a meio não pode deixar as outras janelas caladas.
  useEffect(() => {
    if (!lesson) return;
    voice.pause();
    const resume = () => voice.resume();
    addEventListener("pagehide", resume);
    return () => { removeEventListener("pagehide", resume); resume(); };
  }, [lesson, voice]);
  if (lesson) return <VoiceTraining store={store} training={training} onClose={() => setLesson(false)} />;
  if (safetyOpen) return <Safety store={store} state={state} onClose={() => setSafetyOpen(false)} />;

  return (
    <div className="talk">
      <ChatList chats={chats} current={current} open={listOpen} onClose={() => setListOpen(false)} onOpen={go}>
        <button className="teach" onClick={() => { setListOpen(false); setLesson(true); }}>Treinar a minha voz</button>
        <button className="wide-button" onClick={() => { setListOpen(false); setSafetyOpen(true); }}>Segurança{later > 0 && <span className="count" aria-label={`${later} por autorizar`}>{later}</span>}</button>
        {!safety?.stopped && <button className="halt" disabled={!online} onClick={() => { setListOpen(false); void store.stopAll(); }}>Parar tudo</button>}
        <AlertsSwitch alerts={alerts} online={online} />
      </ChatList>
      <main
        className={fresh ? "fresh" : undefined}
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          store.attach([...event.dataTransfer.files]);
        }}
      >
        <header>
          <button className="icon only-narrow" aria-label="Conversas" onClick={() => setListOpen(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg>
          </button>
          <h1>{title}</h1>
          <VoiceSwitch voice={voice} />
          <button className="icon only-narrow" aria-label="Nova conversa" onClick={() => go(undefined)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        </header>
        {link.kind === "offline" && <p className="banner" role="status">Sem conexão com o ASTRO. Tentando de novo…</p>}
        {safety?.stopped && <p className="banner alarm" role="status">O ASTRO está parado. <button onClick={() => setSafetyOpen(true)}>Voltar a ligar</button></p>}
        {!safety?.stopped && later > 0 && <p className="banner" role="status">{later === 1 ? "Um pedido espera" : `${later} pedidos esperam`} a sua autorização. <button onClick={() => setSafetyOpen(true)}>Ver</button></p>}
        <Conversation key={current ?? ""} store={store} state={state} />
        <VoiceBar voice={voice} />
        <Composer store={store} attached={state.attached} online={online} running={state.run !== undefined} />
      </main>
    </div>
  );
}

function ChatList({ chats, current, open, onClose, onOpen, children }: {
  chats: readonly Chat[];
  current: string | undefined;
  open: boolean;
  onClose: () => void;
  onOpen: (key: string | undefined) => void;
  children: ReactNode;
}) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    nav.current?.focus();
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [open, onClose]);

  return (
    <>
      {open && <div className="veil" onClick={onClose} />}
      <nav ref={nav} tabIndex={-1} className={open ? "chats open" : "chats"} aria-label="Conversas">
        <div className="brand"><Logo /></div>
        <button className="new" onClick={() => onOpen(undefined)}>Nova conversa</button>
        <ul>
          {chats.map((chat) => (
            <li key={chat.key}>
              <button aria-current={chat.key === current ? "page" : undefined} onClick={() => onOpen(chat.key)}>
                <span className="name">{chat.title}</span>
                {chat.busy
                  ? <span className="busy">respondendo</span>
                  : <time dateTime={new Date(chat.time).toISOString()}>{when(chat.time)}</time>}
              </button>
            </li>
          ))}
        </ul>
        {!chats.length && <p className="quiet">As conversas aparecem aqui, em todos os seus dispositivos.</p>}
        {children}
      </nav>
    </>
  );
}
