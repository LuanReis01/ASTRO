import { useLayoutEffect, useRef, useState } from "react";

export function Composer({ online, running, onSend, onStop }: {
  online: boolean;
  running: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const ready = online && !running && text.trim() !== "";

  useLayoutEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text]);

  const send = () => {
    if (!ready) return;
    onSend(text.trim());
    setText("");
  };

  return (
    <div className="composer">
      <textarea
        ref={area}
        rows={1}
        value={text}
        placeholder="Escreva para o ASTRO"
        aria-label="Mensagem"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // No telemóvel, a tecla muda de linha; envia-se pelo botão.
          const keyboard = matchMedia("(hover: hover)").matches;
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && keyboard) {
            event.preventDefault();
            send();
          }
        }}
      />
      {running ? (
        <button className="round" aria-label="Parar a resposta" disabled={!online} onClick={onStop}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect className="solid" x="7" y="7" width="10" height="10" rx="1.5" /></svg>
        </button>
      ) : (
        <button className="round" aria-label="Enviar" disabled={!ready} onClick={send}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      )}
    </div>
  );
}
