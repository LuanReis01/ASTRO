import { ago, type Status } from "./panel.ts";
import { Stale, useReading, Waiting, type ViewProps } from "./Panel.tsx";

/** Como está o próprio ASTRO. O mesmo que responde a "relatório de sistemas". */
export function StatusView({ store, online }: ViewProps) {
  const { data, failed, reload } = useReading<Status>(store, "astro.status.get", online);
  if (!data) return <Waiting failed={failed} what="O ASTRO" onRetry={() => void reload()} />;
  const { problems, server, resting, extra, pc } = data;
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

const Meter = ({ name, value }: { name: string; value: number }) => (
  <li className="line"><p className="what">{name}</p><meter min={0} max={100} value={value} aria-label={name} /><p className="quiet">{value}%</p></li>
);
