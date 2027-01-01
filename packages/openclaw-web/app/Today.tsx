import { useState, useSyncExternalStore, type ReactNode } from "react";
import { coming, day, dueNow, noticesOf, type Coming, type Diary, type Meeting, type Status, type TaskList } from "./panel.ts";
import { Stale, useReading, Waiting, type View, type ViewProps } from "./Panel.tsx";

const WIDE = "(min-width: 68rem)";
/** Com três colunas, os quadros cabem ao lado da conversa. Sem isso, são uma vista. */
export const useWide = () => useSyncExternalStore((changed) => {
  const wide = matchMedia(WIDE);
  wide.addEventListener("change", changed);
  return () => wide.removeEventListener("change", changed);
}, () => matchMedia(WIDE).matches);

/** O que há agora: agenda, tarefas e avisos. Ao lado de uma vista, o que ela já mostra (`shown`) não se repete. */
export function Today({ shown, ...props }: ViewProps & { shown?: View | undefined }) {
  return (
    <>
      {shown !== "tasks" && <><AgendaCard {...props} /><TasksCard {...props} /></>}
      {shown !== "status" && <NoticesCard {...props} />}
    </>
  );
}

function Card({ name, count, more, onMore, children }: { name: string; count?: number | undefined; more: string; onMore: () => void; children: ReactNode }) {
  return (
    <section className="widget" aria-label={name}>
      <header>
        <h2>{name}{count ? <span className="count">{count}</span> : null}</h2>
        <button className="link" aria-label={`${more}: ${name}`} onClick={onMore}>{more}</button>
      </header>
      {children}
    </section>
  );
}

function AgendaCard({ store, online, go }: ViewProps) {
  const { data, failed, reload } = useReading<{ upcoming: readonly Coming[] }>(store, "astro.agenda.list", online);
  const calendar = useReading<{ linked: boolean; meetings: readonly Meeting[] }>(store, "astro.agenda.calendar", online);
  const next = data && coming(data.upcoming, calendar.data?.meetings ?? []);
  return (
    <Card name="Agenda" more="Ver tudo" onMore={() => go("tasks")}>
      {!next ? <Waiting failed={failed} what="A agenda" onRetry={() => void reload()} /> : (
        <>
          <Stale failed={failed} />
          {calendar.failed && <p className="problem">O Google Calendar não respondeu.</p>}
          {!next.length && calendar.data && !calendar.failed && <p className="quiet">Nada marcado para hoje nem amanhã.</p>}
          <ul>{next.map(({ id, what, at, about }) => <li key={id}><p className="what">{what}</p><p className="quiet">{[at, ...about].join(" · ")}</p></li>)}</ul>
        </>
      )}
    </Card>
  );
}

function TasksCard({ store, online, go }: ViewProps) {
  const { data, failed, reload } = useReading<TaskList>(store, "astro.tasks.list", online);
  const [busy, setBusy] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const finish = async (id: number) => {
    setBusy(id);
    setProblem((await store.act("astro_tasks", { action: "update", tasks: [{ id, status: "done" }] })).problem);
    await reload();
    setBusy(undefined);
  };
  const due = data && dueNow(data.open, data.today);
  return (
    <Card name="Tarefas" count={due?.urgent} more="Ver tudo" onMore={() => go("tasks")}>
      {!due ? <Waiting failed={failed} what="A lista de tarefas" onRetry={() => void reload()} /> : (
        <>
          <Stale failed={failed} />
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!due.shown.length && <p className="quiet">Nenhuma tarefa aberta.</p>}
          <ul>
            {due.shown.map(({ id, title, due: until }) => (
              <li key={id} className="line">
                <label className="tick"><input type="checkbox" checked={busy === id} disabled={busy !== undefined || !online} aria-label={`Concluir: ${title}`} onChange={() => void finish(id)} /></label>
                <div className="body">
                  <p className="what">{title}</p>
                  {until && <p className={until < data.today ? "problem" : "quiet"}>{until < data.today ? `atrasada, era para ${day(until)}` : until === data.today ? "para hoje" : `até ${day(until)}`}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function NoticesCard({ store, online, later, go }: ViewProps) {
  const status = useReading<Status>(store, "astro.status.get", online);
  const diary = useReading<Diary>(store, "astro.diary.get", online);
  const notices = noticesOf(status.data, diary.data);
  const failed = status.failed || diary.failed;
  return (
    <Card name="Avisos" count={later + (status.data?.problems.length ?? 0)} more="Ver estado" onMore={() => go("status")}>
      {failed && <p className="problem" role="status">Não consegui ler todos os avisos. <button className="link" onClick={() => { void status.reload(); void diary.reload(); }}>Tentar de novo</button></p>}
      {later > 0 && <p>{later === 1 ? "Um pedido espera" : `${later} pedidos esperam`} a sua autorização. <button className="link" onClick={() => go("safety")}>Decidir</button></p>}
      {!failed && !later && !notices.length && (status.data && diary.data ? <p className="quiet">Nenhum aviso hoje.</p> : <p className="thinking" role="status">Carregando…</p>)}
      <ul>{notices.map(({ id, what, about, bad }) => <li key={id}><p className={bad ? "what problem" : "what"}>{what}</p><p className="quiet">{about}</p></li>)}</ul>
    </Card>
  );
}
