import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Mode, Voice } from "./voice/voice.ts";

const SAYS: Readonly<Record<Exclude<Mode, "off">, string>> = {
  starting: "Preparando a escuta…",
  waiting: "Diga “ASTRO” e faça o seu pedido",
  hearing: "Ouvindo…",
  thinking: "Pensando…",
  speaking: "Fale por cima para interromper",
  blocked: "Toque na página para eu começar a ouvir",
  elsewhere: "Outra janela já está ouvindo",
};

/** A esfera e o estado da conversa falada. */
export function VoiceBar({ voice }: { voice: Voice }) {
  const { mode, problem } = useSyncExternalStore(voice.watch, voice.get);
  if (mode === "off") return problem ? <p className="ear problem" role="alert">{problem}</p> : null;
  return (
    <div className={`ear ${mode}`}>
      <Orb voice={voice} mode={mode} />
      <p role="status">{problem ?? SAYS[mode]}</p>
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

const POINTS = 420;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Uma esfera de pontos: incha com a voz da pessoa e ondula com a do ASTRO. */
function Orb({ voice, mode }: { voice: Voice; mode: Mode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(mode);
  useEffect(() => { now.current = mode; }, [mode]);

  useEffect(() => {
    const surface = canvas.current;
    const pen = surface?.getContext("2d");
    if (!surface || !pen) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let person = 0;
    let astro = 0;
    let turn = 0;
    let last = performance.now();

    const draw = (time: number) => {
      const elapsed = Math.min(0.1, (time - last) / 1000);
      last = time;
      const levels = voice.levels();
      const attentive = now.current === "hearing";
      const ease = 1 - Math.exp(-elapsed * 12);
      person += ((attentive ? levels.person : levels.person * 0.25) - person) * ease;
      astro += (levels.astro - astro) * ease;
      const moving = !still.matches;
      if (moving) turn += elapsed * (now.current === "thinking" ? 1.8 : 0.35 + astro);

      const scale = devicePixelRatio;
      const size = surface.clientWidth;
      if (surface.width !== Math.round(size * scale)) surface.width = surface.height = Math.round(size * scale);
      const style = getComputedStyle(surface);
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, size, size);
      pen.fillStyle = style.color;
      const radius = size * (0.33 + (moving ? person * 0.11 : 0));
      for (let i = 0; i < POINTS; i++) {
        const y = 1 - (2 * (i + 0.5)) / POINTS;
        const ring = Math.sqrt(1 - y * y);
        const angle = i * GOLDEN + turn;
        const depth = Math.sin(angle) * ring;
        const wave = moving ? 1 + astro * 0.3 * Math.sin(y * 9 + time / 110) * ring : 1;
        const near = (depth + 1) / 2;
        pen.globalAlpha = Math.min(1, 0.16 + near * 0.6 + (person + astro) * 0.3);
        pen.beginPath();
        pen.arc(size / 2 + Math.cos(angle) * ring * radius * wave, size / 2 + y * radius * wave, size * (0.004 + near * 0.009), 0, 7);
        pen.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [voice]);

  return <canvas ref={canvas} className="orb" aria-hidden="true" />;
}
