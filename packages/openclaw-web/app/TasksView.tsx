import { useState, type FormEvent } from "react";
import { aboutLong, byUrgency, day, isOpen, moment, type Coming, type LongList, type LongWork, type Project, type Task, type TaskList } from "./panel.ts";
import { Stale, Sure, useReading, Waiting, type ViewProps } from "./Panel.tsx";

type Change = (args: object) => Promise<string | undefined>;

/** A lista de tarefas e o que está marcado na agenda. */
export function TasksView({ store, online }: ViewProps) {
  const { data, failed, reload } = useReading<TaskList>(store, "astro.tasks.list", online);
  const agenda = useReading<{ upcoming: readonly Coming[] }>(store, "astro.agenda.list", online);
  const long = useReading<LongList>(store, "astro.long.list", online);
  const [problem, setProblem] = useState<string>();
  /** Muda a lista e volta a lê-la. */
  const change: Change = async (args) => {
    const result = await store.act("astro_tasks", args);
    setProblem(result.problem);
    await reload();
    return result.problem;
  };
  const steer = async (args: object) => {
    setProblem((await store.act("astro_long", args)).problem);
    await long.reload();
  };
  const cancel = async ({ id, content }: Coming) => {
    setProblem((await store.act("astro_agenda_cancel", { id, content })).problem);
    await agenda.reload();
  };
  const closed = (name: string, tasks: readonly Task[]) => tasks.length > 0 && (
    <details>
      <summary>{name}</summary>
      <ul className="rows">
        {tasks.map(({ id, title }) => (
          <li key={id} className="line">
            <p className="what">{title}</p>
            <button disabled={!online} aria-label={`Reabrir: ${title}`} onClick={() => void change({ action: "update", tasks: [{ id, status: "open" }] })}>Reabrir</button>
          </li>
        ))}
      </ul>
    </details>
  );
  return (
    <>
      <Stale failed={failed && data !== undefined || agenda.failed && agenda.data !== undefined || long.failed && long.data !== undefined} />
      {data ? (
        <>
          <NewTask online={online} change={change} />
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!data.open.length && <p className="quiet">Nenhuma tarefa aberta.</p>}
          {byUrgency(data.open, data.today).map(([name, tasks]) => (
            <section key={name} aria-label={name}>
              <h2>{name} <span className="quiet">{tasks.length}</span></h2>
              <ul className="rows">{tasks.map((task) => <TaskRow key={task.id} task={task} online={online} change={change} />)}</ul>
            </section>
          ))}
          {data.more > 0 && <p className="quiet">Há mais {data.more} tarefas abertas que não cabem aqui.</p>}
          {data.projects.length > 0 && <ProjectRows projects={data.projects} />}
          {closed("Últimas concluídas", data.done)}
          {closed("Deixadas de lado", data.dropped)}
        </>
      ) : <Waiting failed={failed} what="A lista de tarefas" onRetry={() => void reload()} />}
      {long.data && long.data.works.length > 0 && <LongRows list={long.data} online={online} steer={steer} />}
      <section aria-label="Lembretes e tarefas agendadas">
        <h2>Lembretes e tarefas agendadas</h2>
        {!agenda.data ? <Waiting failed={agenda.failed} what="A agenda" onRetry={() => void agenda.reload()} />
          : !agenda.data.upcoming.length ? <p className="quiet">Nada marcado. Peça na conversa: “Me lembra de ligar para o banco amanhã às 10”.</p>
          : (
            <ul className="rows">
              {agenda.data.upcoming.map((one) => (
                <li key={one.id}>
                  <p className="what">{one.content}</p>
                  <p className="quiet">{[moment(one.at), ...(one.repeat ? [one.repeat] : []), ...(one.kind === "task" ? ["faço eu nessa hora"] : [])].join(" · ")}</p>
                  <div className="acts"><Sure label="Cancelar" question={one.repeat ? "Cancelar este e todos os próximos?" : "Cancelar isto?"} yes="Sim, cancelar" disabled={!online} onYes={() => cancel(one)} /></div>
                </li>
              ))}
            </ul>
          )}
      </section>
    </>
  );
}

/** Os trabalhos longos. O resultado entrega-se na conversa; aqui vê-se em que pé estão. */
function LongRows({ list: { works, paused }, online, steer }: { list: LongList; online: boolean; steer: (args: object) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const act = async (action: string, id: number) => { setBusy(true); await steer({ action, id }); setBusy(false); };
  const row = (one: LongWork) => {
    const { id, title, status, steps, log } = one;
    return (
      <li key={id}>
        <p className="what">{title}</p>
        <p className="quiet">{aboutLong(one)}</p>
        {(steps.length > 0 || log.length > 0) && (
          <details>
            <summary>Ver o que fiz</summary>
            {steps.length > 0 && <ol className="steps">{steps.map(({ goal, status: end }, i) => <li key={i}>{goal}{end === "done" ? " ✓" : end === "failed" ? " (falhou)" : ""}</li>)}</ol>}
            {log.map(({ at, text }, i) => <p key={i} className="quiet">{new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · {text}</p>)}
          </details>
        )}
        {isOpen(one) && (
          <div className="acts">
            {status === "paused" ? <button disabled={busy || !online} onClick={() => void act("resume", id)}>Continuar</button> : <button disabled={busy || !online} onClick={() => void act("pause", id)}>Pausar</button>}
            <button disabled={busy || !online} onClick={() => void act("finish", id)}>Acabar já</button>
            <Sure label="Parar" question="Parar sem resultado?" yes="Sim, parar" disabled={busy || !online} onYes={() => act("stop", id)} />
          </div>
        )}
      </li>
    );
  };
  return (
    <section aria-label="Trabalhos longos">
      <h2>Trabalhos longos</h2>
      {paused && works.some(isOpen) && <p className="quiet">{paused}</p>}
      <ul className="rows">{works.filter(isOpen).map(row)}</ul>
      {works.some((one) => !isOpen(one)) && (
        <details><summary>Acabados</summary><ul className="rows">{works.filter((one) => !isOpen(one)).map(row)}</ul></details>
      )}
    </section>
  );
}

/** Só para ver. Mudar um projeto pede-se na conversa. */
function ProjectRows({ projects }: { projects: readonly Project[] }) {
  return (
    <section aria-label="Projetos">
      <h2>Projetos <span className="quiet">{projects.length}</span></h2>
      <ul className="rows">
        {projects.map(({ id, name, goal, due, status, open, done, next, last }) => (
          <li key={id}>
            <p className="what">{name}</p>
            <p className="quiet">{[...(status === "paused" ? ["em pausa"] : []), ...(due ? [`prazo: ${day(due)}`] : []), ...(open + done ? [`${done} de ${open + done} tarefas feitas`] : [])].join(" · ")}</p>
            {goal && <p className="quiet">{goal}</p>}
            {next && <p className="quiet">A seguir: {next}</p>}
            {last && <p className="quiet">{day(last.at)}: {last.content}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewTask({ online, change }: { online: boolean; change: Change }) {
  const [busy, setBusy] = useState(false);
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const due = String(data.get("due"));
    setBusy(true);
    const problem = await change({ action: "add", tasks: [{ title: String(data.get("title")).trim(), ...(due && { due }) }] });
    setBusy(false);
    if (!problem) form.reset();
  };
  return (
    <form className="add" onSubmit={(event) => void add(event)}>
      <label className="field">Nova tarefa<input name="title" required maxLength={200} pattern=".*\S.*" autoComplete="off" /></label>
      <label className="field">Prazo<input name="due" type="date" /></label>
      <button className="primary" disabled={busy || !online}>Adicionar</button>
    </form>
  );
}

function TaskRow({ task, online, change }: { task: Task; online: boolean; change: Change }) {
  const { id, title, project, notes, due } = task;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const update = async (change_: object) => {
    setBusy(true);
    const problem = await change({ action: "update", tasks: [{ id, ...change_ }] });
    setBusy(false);
    return problem;
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    // Vazio quer dizer "sem".
    if (!await update(Object.fromEntries(["title", "project", "due", "notes"].map((name) => [name, String(data.get(name)).trim()])))) setEditing(false);
  };
  if (editing) return (
    <li>
      <form className="edit" onSubmit={(event) => void save(event)}>
        <label className="field">Tarefa<input name="title" required maxLength={200} defaultValue={title} autoFocus /></label>
        <label className="field">Projeto<input name="project" maxLength={80} defaultValue={project ?? ""} /></label>
        <label className="field">Prazo<input name="due" type="date" defaultValue={due ?? ""} /></label>
        <label className="field">Notas<textarea name="notes" rows={3} maxLength={2000} defaultValue={notes ?? ""} /></label>
        <div className="choices">
          <button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>
          <button type="button" disabled={busy || !online} onClick={() => void update({ status: "dropped" })}>Deixar de lado</button>
          <button className="primary" disabled={busy || !online}>Guardar</button>
        </div>
      </form>
    </li>
  );
  const about = [...(due ? [day(due)] : []), ...(project ? [project] : [])].join(" · ");
  return (
    <li className="line">
      <label className="tick">
        <input type="checkbox" checked={busy} disabled={busy || !online} aria-label={`Concluir: ${title}`} onChange={() => void update({ status: "done" })} />
      </label>
      <div className="body">
        <p className="what">{title}</p>
        {about && <p className="quiet">{about}</p>}
        {notes && <p className="quiet steps">{notes}</p>}
      </div>
      <button aria-label={`Editar: ${title}`} disabled={!online} onClick={() => setEditing(true)}>Editar</button>
    </li>
  );
}
