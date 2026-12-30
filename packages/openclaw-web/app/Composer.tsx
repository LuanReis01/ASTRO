import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Waiting } from "./Documents.tsx";
import { ACCEPT, type Attached } from "./files.ts";
import type { Store } from "./store.ts";
import { isStopAll } from "./voice/words.ts";

/** Guardado só nesta janela: o iPhone descarrega as páginas em segundo plano. */
const DRAFT = "astro.rascunho";

export function Composer({ store, attached, online, running }: {
  store: Store;
  attached: readonly Attached[];
  online: boolean;
  running: boolean;
}) {
  const [text, setText] = useState(() => sessionStorage.getItem(DRAFT) ?? "");
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const uploading = attached.some(({ doc, problem }) => !doc && !problem);
  // A paragem de emergência não espera pelo fim de uma resposta.
  const halts = isStopAll(text);
  const ready = online && (!running || halts) && !uploading && (text.trim() !== "" || attached.some(({ doc }) => doc));

  useLayoutEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    if (text) sessionStorage.setItem(DRAFT, text);
    else sessionStorage.removeItem(DRAFT);
  }, [text]);

  const send = () => {
    if (!ready) return;
    void store.send(text.trim());
    setText("");
  };

  return (
    <div className="composer">
      <Waiting store={store} attached={attached} />
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={({ currentTarget }) => {
          store.attach([...currentTarget.files ?? []]);
          // Sem isto, escolher outra vez o mesmo ficheiro não fazia nada.
          currentTarget.value = "";
        }}
      />
      <button className="icon attach" aria-label="Enviar arquivo ou foto" disabled={!online} onClick={() => picker.current?.click()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7" /></svg>
      </button>
      <textarea
        ref={area}
        rows={1}
        value={text}
        placeholder="Escreva para o ASTRO"
        aria-label="Mensagem"
        onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          if (!event.clipboardData.files.length) return;
          event.preventDefault();
          store.attach([...event.clipboardData.files]);
        }}
        onKeyDown={(event) => {
          // No telemóvel, a tecla muda de linha; envia-se pelo botão.
          const keyboard = matchMedia("(hover: hover)").matches;
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && keyboard) {
            event.preventDefault();
            send();
          }
        }}
      />
      {running && !halts ? (
        <button className="round" aria-label="Parar a resposta" disabled={!online} onClick={() => void store.stop()}>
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
