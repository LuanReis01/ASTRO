import { useEffect, useRef, useState, type FormEvent } from "react";
import { Details } from "./Approvals.tsx";
import { PinField, PinForm } from "./PinForm.tsx";
import type { Later, State, Store } from "./store.ts";
import { titleOf, when } from "./words.ts";

const DONE = "Pronto, feito.";

/** Parar e voltar a ligar, decidir o que ficou à espera e guardar o PIN. */
export function Safety({ store, state, onVoice, onClose }: { store: Store; state: State; onVoice: () => void; onClose: () => void }) {
  const { safety, link, problem } = state;
  const online = link.kind === "online";
  const title = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<string>();
  useEffect(() => { title.current?.focus(); }, []);

  return (
    <main className="gate safety">
      <h1 ref={title} tabIndex={-1}>Segurança</h1>
      {!online && <p className="problem" role="status">Sem conexão com o ASTRO. Tentando de novo…</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!safety ? <p className="thinking" role="status">Carregando…</p> : (
        <>
          {safety.stopped ? (
            <section className="approval" aria-labelledby="stopped">
              <h2 id="stopped">O ASTRO está parado</h2>
              <p>Ele não responde nem faz nada até você voltar a ligá-lo. Os lembretes que você marcou continuam tocando.</p>
              {safety.pin
                ? <PinForm store={store} exists action="Voltar a ligar" onPin={(pin) => store.resume(pin)} />
                : <div className="choices"><button className="primary" disabled={!online} onClick={() => void store.resume().then(setNotice)}>Voltar a ligar</button></div>}
            </section>
          ) : (
            <section>
              <button className="halt" disabled={!online} onClick={() => void store.stopAll()}>Parar tudo</button>
              <p className="quiet">Interrompe na hora o que o ASTRO estiver fazendo e não o deixa fazer mais nada. Também funciona dizendo “ASTRO, para tudo”.</p>
            </section>
          )}

          <section aria-labelledby="later">
            <h2 id="later">Por autorizar</h2>
            {notice && <p role="status">{notice}</p>}
            {!safety.later.length && <p className="quiet">Nada à espera. Quando o ASTRO pedir uma autorização e você não responder, o pedido fica aqui por 7 dias.</p>}
            {safety.later.map((one) => <LaterCard key={one.id} store={store} request={one} pin={safety.pin} online={online} onDecided={setNotice} />)}
          </section>

          <section aria-labelledby="voice">
            <h2 id="voice">Autorizar por voz</h2>
            <p className="quiet">Numa conversa falada, eu leio o pedido e você responde “eu autorizo” ou “eu recuso”. Para eu saber que é você, grave antes a sua voz. O que pede o PIN continua a pedi-lo.</p>
            <button onClick={onVoice}>Gravar a minha voz</button>
          </section>

          <PinSection store={store} exists={safety.pin} />
        </>
      )}
      <button onClick={onClose}>Voltar à conversa</button>
    </main>
  );
}

function LaterCard({ store, request, pin, online, onDecided }: {
  store: Store; request: Later; pin: boolean; online: boolean; onDecided: (notice: string | undefined) => void;
}) {
  const { id, toolName, description, level, askedAt } = request;
  const [busy, setBusy] = useState(false);
  const decide = async (decision: "allow" | "deny", typed?: string) => {
    setBusy(true);
    onDecided(undefined);
    const problem = await store.decideLater(id, decision, typed);
    setBusy(false);
    // Se falhou depois de autorizado, o pedido já saiu da lista e o aviso tem de ficar fora dele.
    const kept = store.get().safety?.later.some((one) => one.id === id);
    if (!problem || !kept) onDecided(problem ?? (decision === "allow" ? DONE : "Recusado."));
    return problem;
  };
  const [problem, setProblem] = useState<string>();
  return (
    <section className="approval" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{titleOf(toolName, description) ?? `Autorizar ${toolName}?`}</h3>
      <Details description={description} />
      <p className="quiet">Pedido {when(askedAt)} · Ferramenta: {toolName}</p>
      {level === 3
        ? <PinForm store={store} exists={pin} action="Autorizar" onPin={(typed) => decide("allow", typed)} onRefuse={() => void decide("deny")} />
        : (
          <div className="choices">
            <button disabled={busy || !online} onClick={() => void decide("deny").then(setProblem)}>Recusar</button>
            <button className="primary" disabled={busy || !online} onClick={() => void decide("allow").then(setProblem)}>Autorizar uma vez</button>
          </div>
        )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}

function PinSection({ store, exists }: { store: Store; exists: boolean }) {
  const [changing, setChanging] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <section aria-labelledby="pin">
      <h2 id="pin">PIN</h2>
      <p className="quiet">Seis números que só você sabe. O ASTRO pede o PIN para apagar coisas, mudar o que é crítico e voltar a ligar depois de parado. Só se digita aqui na página: nunca o diga em voz alta nem o escreva na conversa.</p>
      {saved && <p role="status">PIN guardado.</p>}
      {!exists && <PinForm store={store} exists={false} action="Criar PIN" onPin={async () => { setSaved(true); return undefined; }} />}
      {exists && !changing && <button onClick={() => { setSaved(false); setChanging(true); }}>Mudar o PIN</button>}
      {exists && changing && <ChangePin store={store} onClose={(done) => { setChanging(false); setSaved(done); }} />}
      {exists && <p className="quiet">Esqueceu? Apague-o na VM com <code>sudo astro pin apagar</code> e crie outro aqui.</p>}
    </section>
  );
}

function ChangePin({ store, onClose }: { store: Store; onClose: (done: boolean) => void }) {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const [current, pin, again] = ["current", "pin", "again"].map((name) => String(new FormData(event.currentTarget).get(name)));
    if (pin !== again) return setProblem("Os dois PINs novos não são iguais.");
    setBusy(true);
    const found = await store.setPin(pin!, current);
    setBusy(false);
    if (found) setProblem(found);
    else onClose(true);
  };
  return (
    <form className="pin" onSubmit={(event) => void submit(event)}>
      <PinField name="current" label="PIN atual" />
      <PinField name="pin" label="PIN novo" />
      <PinField name="again" label="Repita o PIN novo" />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="choices">
        <button type="button" onClick={() => onClose(false)}>Cancelar</button>
        <button className="primary" disabled={busy}>Guardar</button>
      </div>
    </form>
  );
}
