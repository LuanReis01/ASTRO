import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { animate } from "./eclipse.ts";
import { ASKS } from "./island.ts";
import { Mark } from "./Logo.tsx";
import type { Mode, Voice } from "./voice/voice.ts";

const SAYS: Readonly<Record<Exclude<Mode, "off">, string>> = {
  starting: "Preparando a escuta…",
  waiting: "Diga “ASTRO” e faça o seu pedido",
  open: "Pode falar, sem dizer “ASTRO”",
  hearing: "Ouvindo…",
  thinking: "Pensando…",
  speaking: "Diga “ASTRO” para interromper",
  blocked: "Toque na página para eu começar a ouvir",
  elsewhere: "Outra janela já está ouvindo",
};

/** O estado numa palavra, para quando há mais coisas à vista. */
const STATE: Readonly<Record<Mode, string>> = {
  off: "Escuta desligada", starting: "Preparando", waiting: "À espera", open: "Em conversa", hearing: "Ouvindo",
  thinking: "Pensando", speaking: "Falando", blocked: "Em pausa", elsewhere: "Em outra janela",
};

/** Ao lado do estado, só se diz o que ele ainda não disse. */
const HINT: Readonly<Partial<Record<Mode, string>>> = { starting: "", hearing: "", thinking: "" };

/** Nestes estados basta a luz: sozinho no ecrã, o eclipse não leva legenda. Quem usa leitor de ecrã ouve-a na mesma. */
const CLEAR: ReadonlySet<Mode> = new Set(["waiting", "open", "hearing", "thinking", "speaking"]);

/** O eclipse e o estado da conversa falada. `alone` é quando só ele está no ecrã. `small`, com a janela encolhida a um canto. `busy` é quando responde ao que se escreveu. */
export function VoiceBar({ voice, alone, small, busy }: { voice: Voice; alone: boolean; small: boolean; busy: boolean }) {
  const { mode: heard, problem, asks, line } = useSyncExternalStore(voice.watch, voice.get);
  const written = (small || !alone) && busy && !problem && !asks && (heard === "off" || heard === "waiting");
  const mode = written ? "thinking" : heard;
  // Sem o desenho em movimento, a luz não diz nada: volta a legenda.
  const [flat, setFlat] = useState(false);
  const asking = asks && mode !== "hearing";
  if (small) {
    // Numa linha ou duas, como na ilha: o que ouviu, o que está a dizer, ou o que se pode fazer.
    const says = problem ?? (asking ? ASKS : mode === "thinking" && line ? `“${line}”` : mode === "speaking" && line ? line : mode === "off" ? undefined : HINT[mode] ?? SAYS[mode]);
    return (
      <div className={`ear ${mode}`}>
        <Orb voice={voice} mode={mode} flat={flat} onFlat={setFlat} />
        <div className="words" role="status">
          <p className="state">{STATE[mode]}</p>
          {says && <p className="line">{says}</p>}
          {mode === "off" && <button className="link" onClick={() => void voice.start()}>Ligar a escuta</button>}
        </div>
      </div>
    );
  }
  return (
    <div className={`ear ${mode}`}>
      <Orb voice={voice} mode={mode} flat={flat} onFlat={setFlat} />
      {!alone && <p className="state" role="status">{STATE[mode]}</p>}
      {mode === "off"
        ? (
          <>
            {problem && <p className="problem" role="alert">{problem}</p>}
            <button className="listen" onClick={() => void voice.start()}>Ligar a escuta</button>
          </>
        )
        : !written && <p role={alone ? "status" : undefined} className={alone && !flat && !problem && !asking && CLEAR.has(mode) ? "unseen" : undefined}>{problem ?? (asking ? ASKS : alone ? SAYS[mode] : HINT[mode] ?? SAYS[mode])}</p>}
    </div>
  );
}

export function VoiceSwitch({ voice }: { voice: Voice }) {
  const on = useSyncExternalStore(voice.watch, voice.get).mode !== "off";
  return (
    <button className="icon" aria-pressed={on} aria-label="Ouvir a palavra ASTRO" title={on ? "Parar de ouvir" : "Ouvir a palavra ASTRO"}
      onClick={() => (on ? voice.stop() : void voice.start())}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
        {!on && <path d="M4 4l16 16" />}
      </svg>
    </button>
  );
}

/** O eclipse: a voz da pessoa é puxada para o disco e a do ASTRO sai dele em ondas. */
function Orb({ voice, mode, flat, onFlat }: { voice: Voice; mode: Mode; flat: boolean; onFlat: (flat: true) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(mode);
  useEffect(() => { now.current = mode; }, [mode]);
  useEffect(() => {
    if (!canvas.current) return;
    const stop = animate(canvas.current, () => now.current, () => voice.levels());
    if (!stop) onFlat(true);
    return stop;
  }, [voice, onFlat]);
  return <div className="orb" aria-hidden="true">{flat ? <Mark /> : <canvas ref={canvas} />}</div>;
}
