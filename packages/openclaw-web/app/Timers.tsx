import { useEffect, useState } from "react";
import type { Coming } from "./panel.ts";
import { useReading } from "./Panel.tsx";
import type { State, Store } from "./store.ts";
import { left, soon } from "./timers.ts";

/** Os lembretes da próxima hora, a contar para trás. O aviso é o do lembrete: aqui só se vê quanto falta. */
export function Timers({ store, state: { run, link } }: { store: Store; state: State }) {
  const { data, reload } = useReading<{ upcoming: readonly Coming[] }>(store, "astro.agenda.list", link.kind === "online");
  const [now, setNow] = useState(Date.now);
  const [asking, setAsking] = useState<string>();
  const [failed, setFailed] = useState(false);
  // Acabado de pedir, aparece logo.
  useEffect(() => { if (run === undefined && link.kind === "online") void reload(); }, [run === undefined, link.kind, reload]);
  const shown = soon(data?.upcoming ?? [], now);
  const any = (data?.upcoming.length ?? 0) > 0;
  useEffect(() => {
    if (!any) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [any]);
  if (!shown.length) return null;

  const cancel = async ({ id, content }: Coming) => {
    setFailed((await store.act("astro_agenda_cancel", { id, content })).problem !== undefined);
    setAsking(undefined);
    await reload();
  };
  return (
    <ul className="timers" aria-label="A contar">
      {shown.map((one) => (
        <li key={one.id}>
          {asking === one.id ? (
            <>
              <span className="what">Cancelar?</span>
              <button autoFocus onClick={() => setAsking(undefined)}>Não</button>
              <button onClick={() => void cancel(one)}>Sim</button>
            </>
          ) : (
            <>
              <span className="what">{one.content}</span>
              <time role="timer">{left(one.at, now)}</time>
              <button className="icon" aria-label={`Cancelar: ${one.content}`} onClick={() => setAsking(one.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
              </button>
            </>
          )}
        </li>
      ))}
      {failed && <li role="alert">Não consegui cancelar.</li>}
    </ul>
  );
}
