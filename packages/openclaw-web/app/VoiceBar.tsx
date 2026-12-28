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

const ASKS = "Diga “ASTRO, pode enviar” ou “ASTRO, cancela”";

/** O eclipse e o estado da conversa falada. */
export function VoiceBar({ voice }: { voice: Voice }) {
  const { mode, problem, asks } = useSyncExternalStore(voice.watch, voice.get);
  if (mode === "off") return problem ? <p className="ear problem" role="alert">{problem}</p> : null;
  return (
    <div className={`ear ${mode}`}>
      <Orb voice={voice} mode={mode} />
      <p role="status">{problem ?? (asks && mode !== "hearing" ? ASKS : SAYS[mode])}</p>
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
function Orb({ voice, mode }: { voice: Voice; mode: Mode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(mode);
  const [flat, setFlat] = useState(false);
  useEffect(() => { now.current = mode; }, [mode]);
  useEffect(() => {
    if (!canvas.current) return;
    const stop = animate(canvas.current, () => now.current, () => voice.levels());
    if (!stop) setFlat(true);
    return stop;
  }, [voice]);
  return <div className="orb" aria-hidden="true">{flat ? <Mark /> : <canvas ref={canvas} />}</div>;
}
