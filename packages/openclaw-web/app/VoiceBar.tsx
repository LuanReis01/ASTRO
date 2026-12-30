import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { animate } from "./eclipse.ts";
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

const ASKS = "Diga “eu autorizo” ou “eu recuso”";

/** Nestes estados basta a luz: sozinho no ecrã, o eclipse não leva legenda. Quem usa leitor de ecrã ouve-a na mesma. */
const CLEAR: ReadonlySet<Mode> = new Set(["waiting", "open", "hearing", "thinking", "speaking"]);

/** O eclipse e o estado da conversa falada. `alone` é quando só ele está no ecrã. */
export function VoiceBar({ voice, alone }: { voice: Voice; alone: boolean }) {
  const { mode, problem, asks } = useSyncExternalStore(voice.watch, voice.get);
  // Sem o desenho em movimento, a luz não diz nada: volta a legenda.
  const [flat, setFlat] = useState(false);
  const asking = asks && mode !== "hearing";
  return (
    <div className={`ear ${mode}`}>
      <Orb voice={voice} mode={mode} flat={flat} onFlat={setFlat} />
      {mode === "off"
        ? (
          <>
            {problem && <p className="problem" role="alert">{problem}</p>}
            {alone && <button className="listen" onClick={() => void voice.start()}>Ligar a escuta</button>}
          </>
        )
        : <p role="status" className={alone && !flat && !problem && !asking && CLEAR.has(mode) ? "unseen" : undefined}>{problem ?? (asking ? ASKS : SAYS[mode])}</p>}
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
