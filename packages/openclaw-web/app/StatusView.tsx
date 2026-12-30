import { ago, type Diary, type DiaryLine, type Status } from "./panel.ts";
import { Stale, useReading, Waiting, type ViewProps } from "./Panel.tsx";

/** Como está o próprio ASTRO. O mesmo que responde a "relatório de sistemas". */
export function StatusView({ store, online }: ViewProps) {
  const { data, failed, reload } = useReading<Status>(store, "astro.status.get", online);
  if (!data) return <Waiting failed={failed} what="O ASTRO" onRetry={() => void reload()} />;
  const { problems, server, resting, extra, plan, pc } = data;
  return (
    <>
      <Stale failed={failed} />
      <section aria-label="Resumo">
        {problems.length === 0 ? <p className="summary">Todos os sistemas funcionando.</p> : (
          <>
            <p className="summary problem">{problems.length === 1 ? "Há um problema" : `Há ${problems.length} problemas`}</p>
            <ul className="rows">
              {problems.map(({ text, since, fix }) => (
                <li key={text}><p className="what">{text}</p><p className="quiet">{ago(since)}</p>{fix && <p>{fix}</p>}</li>
              ))}
            </ul>
          </>
        )}
      </section>
      <Done store={store} online={online} />
      {server && (
        <section aria-label="Servidor">
          <h2>Servidor</h2>
          <ul className="rows">
            {server.systems.map(({ name, ok }) => <li key={name} className="line"><p className="what">{name}</p><p className={ok ? "quiet" : "problem"}>{ok ? "Funciona" : "Não responde"}</p></li>)}
            <Meter name="Disco" value={server.disk} />
            <Meter name="RAM" value={server.memory} />
            <li className="line"><p className="what">Última cópia de segurança</p><p className="quiet">{server.backup === null ? "nenhuma" : ago(server.backup)}</p></li>
          </ul>
        </section>
      )}
      {plan && (
        <section aria-label="Claude Pro">
          <h2>Claude Pro</h2>
          {plan.paused && <p className="problem">{plan.paused}</p>}
          <ul className="rows">
            {plan.hours && <Meter name="Janela de 5 horas" value={plan.hours.used} />}
            {plan.week && <Meter name="Semana" value={plan.week.used} />}
            <li className="line"><p className="what">Respostas do Claude hoje</p><p className="quiet">{plan.runs}</p></li>
          </ul>
          <p className="quiet">{plan.at === null ? "Ainda não vi quanto do plano está usado." : `Visto ${ago(plan.at)}. Conta também o que você faz no Claude fora do ASTRO.`}</p>
        </section>
      )}
      <section aria-label="Inteligência e PC">
        <h2>Inteligência e PC</h2>
        <ul className="rows">
          <li className="line"><p className="what">Modelos do dia a dia</p><p className="quiet">{resting.length ? `${resting.join(", ")}: em pausa, provavelmente pelo limite de uso` : "Sem recusas recentes"}</p></li>
          {extra && <li className="line"><p className="what">Perguntas passadas hoje para o Claude Pro</p><p className="quiet">{extra.used} de {extra.limit}</p></li>}
          {pc !== null && <li className="line"><p className="what">PC</p><p className="quiet">{pc ? "Ligado" : "Desligado ou suspenso"}</p></li>}
        </ul>
      </section>
    </>
  );
}

/** O que ele fez e avisou, do mais recente para o mais antigo. */
function Done({ store, online }: Pick<ViewProps, "store" | "online">) {
  const { data } = useReading<Diary>(store, "astro.diary.get", online);
  if (!data) return null;
  return (
    <section aria-label="O que eu fiz">
      <h2>O que eu fiz</h2>
      {data.today.length === 0 ? <p className="quiet">Hoje, nada que mudasse alguma coisa.</p> : <Deeds lines={data.today} />}
      {data.yesterday.length > 0 && <details><summary>Ontem ({data.yesterday.length})</summary><Deeds lines={data.yesterday} /></details>}
    </section>
  );
}

const Deeds = ({ lines }: { lines: readonly DiaryLine[] }) => (
  <ul className="rows">
    {lines.map(({ at, clock, kind, what }, place) => <li key={`${at}-${place}`}><p className="what">{kind === "notice" ? `Avisei: ${what}` : what}</p><p className="quiet">{clock}</p></li>)}
  </ul>
);

const Meter = ({ name, value }: { name: string; value: number }) => (
  <li className="line"><p className="what">{name}</p><meter min={0} max={100} value={value} aria-label={name} /><p className="quiet">{value}%</p></li>
);
