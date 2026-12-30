import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Store } from "./store.ts";
import { CONSENTS, type Enrol } from "./voice/enrol.ts";
import { Meter } from "./VoiceTraining.tsx";

/** O ecrã em que se grava a voz que pode autorizar pedidos. */
export function VoiceConsent({ store, enrol, onClose }: { store: Store; enrol: Enrol; onClose: () => void }) {
  const state = useSyncExternalStore(enrol.watch, enrol.get);
  const online = useSyncExternalStore(store.watch, store.get).link.kind === "online";
  const heading = useRef<HTMLHeadingElement>(null);
  const [known, setKnown] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    heading.current?.focus();
    return () => enrol.stop();
  }, [enrol]);
  useEffect(() => { if (online) void store.knowsVoice().then(setKnown); }, [store, online, state.kind]);
  const start = () => { setProblem(undefined); void enrol.start(); };
  const forget = () => {
    setProblem(undefined);
    store.forgetVoice().then(() => setKnown(false), () => setProblem("Não consegui apagar a sua voz. Tente de novo."));
  };

  return (
    <main className="gate lesson">
      <h1 ref={heading} tabIndex={-1}>Autorizar com a minha voz</h1>
      {state.kind === "ready" && (
        <>
          <p>Leia {CONSENTS.length} frases curtas em voz alta. Depois disso, quando eu pedir uma autorização numa conversa falada, basta responder “eu autorizo” ou “eu recuso”.</p>
          <p>Use o microfone de sempre, com a sala em silêncio e sem mais ninguém falando.</p>
          <p className="quiet">As gravações só vivem nesta página até o fim, e a sua VM não guarda nenhuma. O que fica guardado, na sua VM, são os números que descrevem a sua voz. Você pode apagá-los aqui quando quiser.</p>
          <p className="quiet">Reconhecer uma voz numa frase curta não é infalível: uma pessoa com a voz muito parecida, ou uma gravação sua, pode passar. Por isso, apagar coisas e mudar permissões continua a pedir o PIN.</p>
          {known && <p>Já conheço a sua voz. Gravar de novo substitui a gravação anterior.</p>}
          {(state.problem ?? problem) && <p className="problem" role="alert">{state.problem ?? problem}</p>}
          <div className="choices">
            <button className="primary" disabled={!online} onClick={start}>{known ? "Gravar de novo" : "Aceito, gravar a minha voz"}</button>
            {known && <button disabled={!online} onClick={forget}>Apagar a minha voz</button>}
            <button onClick={onClose}>Voltar</button>
          </div>
        </>
      )}
      {state.kind === "starting" && <p role="status">Preparando o microfone…</p>}
      {state.kind === "saying" && (
        <>
          <p className="quiet">Frase {state.index + 1} de {CONSENTS.length}</p>
          <div aria-live="polite">
            <p className="phrase">{CONSENTS[state.index]!.text}</p>
            <p>{state.again ?? CONSENTS[state.index]!.hint}</p>
          </div>
          <Meter level={enrol.level} />
          <p className="quiet">{state.speaking ? "Ouvindo…" : "Pode falar"}</p>
          <div className="choices"><button onClick={() => enrol.stop()}>Parar</button></div>
        </>
      )}
      {state.kind === "checking" && <p role="status">Conferindo…</p>}
      {state.kind === "done" && (
        <>
          <p role="status">Pronto, já conheço a sua voz. Vale em todos os seus dispositivos.</p>
          <div className="choices"><button className="primary" onClick={onClose}>Pronto</button></div>
        </>
      )}
    </main>
  );
}
