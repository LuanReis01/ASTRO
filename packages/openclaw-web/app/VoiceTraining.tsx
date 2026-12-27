import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Store } from "./store.ts";
import { PHRASES, type Training } from "./voice/training.ts";

/** O ecrã em que o ASTRO aprende a voz do dono. */
export function VoiceTraining({ store, training, onClose }: { store: Store; training: Training; onClose: () => void }) {
  const state = useSyncExternalStore(training.watch, training.get);
  const { personal, link } = useSyncExternalStore(store.watch, store.get);
  const heading = useRef<HTMLHeadingElement>(null);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    heading.current?.focus();
    return () => training.stop();
  }, [training]);
  const online = link.kind === "online";
  const start = () => { setProblem(undefined); void training.start(); };
  const forget = () => {
    setProblem(undefined);
    store.forgetPersonal().catch(() => setProblem("Não consegui apagar o treino. Tente de novo."));
  };

  return (
    <main className="gate lesson">
      <h1 ref={heading} tabIndex={-1}>Treinar a minha voz</h1>
      {state.kind === "ready" && (
        <>
          <p>Eu mostro {PHRASES.length} frases, uma de cada vez. Leia cada uma em voz alta, e eu passo sozinho para a seguinte. Leva uns dois minutos.</p>
          <p>Use o microfone de sempre, no lugar de sempre. Deixe a sala em silêncio e, se outro aparelho seu estiver ouvindo, desligue a escuta nele primeiro.</p>
          <p className="quiet">As gravações só vivem nesta página até o fim do treino. A sua VM transcreve cada uma e não guarda nenhuma. O que fica guardado, na sua VM, são os números que descrevem como você diz “ASTRO”, e valem para todos os seus dispositivos.</p>
          {personal && <p>Já conheço a sua voz. Treinar de novo substitui o treino anterior.</p>}
          {(state.problem ?? problem) && <p className="problem" role="alert">{state.problem ?? problem}</p>}
          <div className="choices">
            <button className="primary" disabled={!online} onClick={start}>{personal ? "Treinar de novo" : "Começar"}</button>
            {personal && <button disabled={!online} onClick={forget}>Esquecer a minha voz</button>}
            <button onClick={onClose}>Voltar</button>
          </div>
        </>
      )}
      {state.kind === "starting" && <p role="status">Preparando o microfone…</p>}
      {state.kind === "saying" && (
        <>
          <p className="quiet">Frase {state.index + 1} de {PHRASES.length}</p>
          <div aria-live="polite">
            <p className="phrase">{PHRASES[state.index]!.text}</p>
            <p>{state.again ?? PHRASES[state.index]!.hint}</p>
          </div>
          <Meter training={training} />
          <p className="quiet">{state.speaking ? "Ouvindo…" : "Pode falar"}</p>
          <div className="choices"><button onClick={() => training.stop()}>Parar</button></div>
        </>
      )}
      {state.kind === "learning" && <p role="status">Aprendendo a sua voz…</p>}
      {state.kind === "done" && (
        <>
          <p role="status">{result(state)}</p>
          <p className="quiet">Cada gravação foi testada sem eu a ter usado para aprender. A partir de agora, este treino vale em todos os seus dispositivos.</p>
          <div className="choices">
            <button className="primary" onClick={onClose}>Pronto</button>
            <button onClick={start}>Treinar de novo</button>
          </div>
        </>
      )}
    </main>
  );
}

function result({ before, now, total }: { before: number; now: number; total: number }): string {
  if (now > before) return `Aprendi. Antes, eu reconhecia ${before} das suas ${total} gravações. Agora reconheço ${now}.`;
  if (now === total) return `Aprendi. Eu já reconhecia as suas ${total} gravações, e continuo a reconhecer todas.`;
  return `Guardei o treino, mas ele não ajudou: reconheço ${now} das ${total} gravações, como antes. Tente de novo mais perto do microfone.`;
}

/** O volume da voz, para se ver que o microfone está a ouvir. */
function Meter({ training }: { training: Training }) {
  const bar = useRef<HTMLMeterElement>(null);
  useEffect(() => {
    let frame = requestAnimationFrame(function draw() {
      if (bar.current) bar.current.value = training.level();
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [training]);
  return <meter ref={bar} min={0} max={1} aria-label="Volume da voz" />;
}
