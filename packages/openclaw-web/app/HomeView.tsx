import { useEffect, useRef, useState } from "react";
import { ago, schedule, stateOf, type Appliance, type House, type Routine, type Status } from "./panel.ts";
import { Stale, Sure, useReading, Waiting, type ViewProps } from "./Panel.tsx";
import type { Acted } from "./store.ts";
import { step } from "./words.ts";

/** Depois de a pessoa largar o brilho, o tempo até mandar. */
const SETTLE_MS = 400;
const LEVEL = { light: "Brilho", fan: "Velocidade", cover: "Abertura", switch: "", climate: "" } as const;

/** Os aparelhos da casa, as rotinas e o PC. */
export function HomeView({ store, online }: ViewProps) {
  const { data, failed, reload } = useReading<House>(store, "astro.home.get", online);
  const pc = useReading<Status>(store, "astro.status.get", online).data?.pc;
  const [notice, setNotice] = useState<Acted>({});
  const act = async (tool: string, args: object, done?: (details: unknown) => string | undefined) => {
    setNotice({});
    const result = await store.act(tool, args);
    const said = result.problem ? undefined : done?.(result.details);
    setNotice(result.problem ? result : { ...(said && { details: said }) });
    await reload();
  };
  const set = (device: Appliance, change: object) => act("astro_home_set", { device: device.id, ...change }, (details) =>
    (details as { confirmed?: boolean } | undefined)?.confirmed === false ? `Mandei, mas ${device.name} ainda não confirmou.` : undefined);
  return (
    <>
      <Stale failed={failed && data !== undefined} />
      {notice.problem && <p className="problem" role="alert">{notice.problem}</p>}
      {typeof notice.details === "string" && <p role="status">{notice.details}</p>}
      {!data ? <Waiting failed={failed} what="A casa" onRetry={() => void reload()} />
        : !data.installed ? <p className="quiet">A casa ainda não está ligada ao ASTRO.</p>
        : (
          <>
            <section aria-label="Casa">
              <h2>Casa</h2>
              {!data.devices.length && <p className="quiet">Nenhum aparelho. Para ligar uma conta, diga “Liga o Smart Life”.</p>}
              <ul className="rows">
                {data.devices.map((device) => <DeviceRow key={device.id} device={device} online={online} onSet={(change) => set(device, change)} />)}
                {data.readings.map(({ name, value }) => <li key={`r-${name}`} className="line"><p className="what">{name}</p><p>{value}</p></li>)}
                {data.alexas.map(({ name, available }) => <li key={`a-${name}`} className="line"><p className="what">{name}</p><p className="quiet">{available ? "Alexa, na internet" : "Alexa, fora da internet"}</p></li>)}
              </ul>
              {data.others.length > 0 && <p className="quiet">Nas suas contas também há aparelhos que não sei controlar: {data.others.join(", ")}.</p>}
              <p className="quiet">Um aparelho novo aparece aqui sozinho, depois de ligado no aplicativo da marca.</p>
            </section>
            <section aria-label="Rotinas">
              <h2>Rotinas</h2>
              {!data.routines ? <p className="problem">Não consegui ler as rotinas.</p>
                : !data.routines.length ? <p className="quiet">Nenhuma. Peça na conversa: “Cria a rotina Boa noite: apaga a luz”.</p>
                : (
                  <ul className="rows">
                    {data.routines.map((routine) => (
                      <RoutineRow key={routine.name} routine={routine} online={online}
                        onRun={() => act("astro_home_routine", { action: "run", name: routine.name }, (details) => {
                          const failures = (details as { failures?: readonly string[] } | undefined)?.failures;
                          return failures?.length ? `${routine.name}: ${failures.join("; ")}.` : `${routine.name}: feito.`;
                        })}
                        onDelete={() => act("astro_home_routine", { action: "delete", name: routine.name })} />
                    ))}
                  </ul>
                )}
            </section>
          </>
        )}
      {pc !== undefined && pc !== null && (
        <section aria-label="Computador">
          <h2>Computador</h2>
          <ul className="rows"><li className="line"><p className="what">PC</p><p className="quiet">{pc ? "Ligado" : "Desligado ou suspenso"}</p></li></ul>
        </section>
      )}
    </>
  );
}

function DeviceRow({ device, online, onSet }: { device: Appliance; online: boolean; onSet: (change: object) => Promise<void> }) {
  const { name, kind, available, on, level, can } = device;
  const [busy, setBusy] = useState(false);
  const [wanted, setWanted] = useState<number>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const set = async (change: object) => {
    setBusy(true);
    await onSet(change);
    setBusy(false);
    setWanted(undefined);
  };
  const slide = (to: number) => {
    setWanted(to);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void set({ on: true, level: to }), SETTLE_MS);
  };
  const usable = available && online && !busy;
  return (
    <li>
      <div className="line">
        <div className="body"><p className="what">{name}</p><p className="quiet">{busy ? "Mandando…" : stateOf(device)}</p></div>
        <button className="switch" role="switch" aria-checked={on} aria-label={name} disabled={!usable} onClick={() => { clearTimeout(timer.current); void set({ on: !on }); }}><span /></button>
      </div>
      {available && on && can.includes("level") && (
        <label className="slide">
          <span className="quiet">{LEVEL[kind]} {wanted ?? level ?? 0}%</span>
          <input type="range" min={1} max={100} value={wanted ?? level ?? 1} disabled={!usable} aria-label={`${LEVEL[kind]}: ${name}`} onChange={(event) => slide(Number(event.target.value))} />
        </label>
      )}
    </li>
  );
}

function RoutineRow({ routine, online, onRun, onDelete }: { routine: Routine; online: boolean; onRun: () => Promise<void>; onDelete: () => Promise<void> }) {
  const { name, steps, lastAt, lastFailures } = routine;
  const [busy, setBusy] = useState(false);
  return (
    <li>
      <p className="what">{name}</p>
      <p className="quiet">{[schedule(routine), ...(lastAt ? [`última vez ${ago(lastAt)}`] : [])].join(" · ")}</p>
      {lastFailures.length > 0 && <p className="problem">Da última vez: {lastFailures.join("; ")}</p>}
      <details><summary>Ver os passos</summary><ol className="steps">{steps.map((one, i) => <li key={i}>{step(one)}</li>)}</ol></details>
      <div className="acts">
        <button disabled={busy || !online} aria-label={`Fazer agora: ${name}`} onClick={() => { setBusy(true); void onRun().finally(() => setBusy(false)); }}>{busy ? "Fazendo…" : "Fazer agora"}</button>
        <Sure label="Apagar" question={`Apagar a rotina ${name}? Para voltar a tê-la, é preciso criá-la de novo.`} yes="Sim, apagar" disabled={!online} onYes={onDelete} />
      </div>
    </li>
  );
}
