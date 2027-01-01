import { useEffect, useRef, useState } from "react";
import { save, touch } from "./Made.tsx";
import { NotesRow } from "./NotesRow.tsx";
import { ago, type PcCopy } from "./panel.ts";
import { useReading, type ViewProps } from "./Panel.tsx";
import { PinForm } from "./PinForm.tsx";

/** O que a pessoa pode fazer com tudo o que o ASTRO sabe dela: ter no PC, levar consigo e apagar. */
export function OwnData(props: ViewProps) {
  return (
    <section aria-label="Os seus dados">
      <h2>Os seus dados</h2>
      <ul className="rows"><NotesRow {...props} /><CopyRow {...props} /><ExportRow {...props} /><EraseRow {...props} /></ul>
    </section>
  );
}

const copyState = ({ computer, online, on, at, problem }: PcCopy): string => {
  if (!computer) return "Precisa do agente do ASTRO instalado no PC.";
  if (problem) return problem;
  if (!on) return at === null ? "Desligada. Põe a memória no PC em arquivos de texto, para ler ou abrir no Obsidian." : "Desligada. Apago a cópia assim que o PC ligar.";
  if (at === null) return online ? "Ligada. A primeira cópia ainda não foi feita." : "Ligada. A primeira cópia fica para quando o PC ligar.";
  return `Está na sua pasta de usuário, em “Memória do ASTRO”. Mudou ${ago(Date.parse(at))}.`;
};

function CopyRow({ store, online }: ViewProps) {
  const { data, failed, reload } = useReading<PcCopy>(store, "astro.pc.copy.get", online);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  if (!data) return failed ? <li><p className="what">Cópia no PC</p><p className="problem">Não consegui ver como está.</p></li> : null;
  const change = async () => {
    setBusy(true);
    setProblem(!await store.copyToPc(!data.on));
    await reload();
    setBusy(false);
  };
  return (
    <li>
      <p className="what">Cópia no PC</p>
      <p className={data.problem ? "problem" : "quiet"}>{copyState(data)}</p>
      {data.computer && <div className="acts"><button disabled={!online || busy} onClick={() => void change()}>{data.on ? "Desligar e apagar do PC" : "Ligar a cópia no PC"}</button></div>}
      {problem && <p className="problem" role="alert">Não deu certo. Tente de novo.</p>}
    </li>
  );
}

function ExportRow({ store, online }: ViewProps) {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const shares = touch();
  const prepare = async () => {
    setBusy(true);
    setProblem(false);
    try {
      const found = await store.exportAll();
      // O iPhone só deixa partilhar logo a seguir a um toque: lá é preciso outro.
      if (shares) setFile(found);
      else save(found);
    } catch (error) {
      console.error(error);
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };
  const share = async (ready: File) => {
    try {
      if (navigator.canShare?.({ files: [ready] })) await navigator.share({ files: [ready] });
      else save(ready);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error(error);
      setProblem(true);
    }
  };
  return (
    <li>
      <p className="what">Levar tudo</p>
      <p className="quiet">Um arquivo .zip com a memória, as notas, as conversas, os documentos e as tarefas. Guarde-o num lugar seguro.</p>
      <div className="acts">
        {file ? <button disabled={busy} onClick={() => void share(file)}>Salvar ou compartilhar</button>
          : <button disabled={!online || busy} onClick={() => void prepare()}>{busy ? "Juntando…" : "Exportar tudo"}</button>}
      </div>
      {problem && <p className="problem" role="alert">Não consegui juntar os seus dados. Tente de novo.</p>}
    </li>
  );
}

function EraseRow({ store, online, pin }: ViewProps) {
  const [asking, setAsking] = useState(false);
  const [left, setLeft] = useState<readonly string[]>();
  const went = useRef(false);
  // O ASTRO reinicia. Quando volta, a página abre de novo, sem nada do que tinha à vista.
  useEffect(() => {
    if (!left) return;
    if (!online) went.current = true;
    else if (went.current && !left.length) location.reload();
  }, [online, left]);
  const erase = async (typed: string) => {
    const answer = await store.eraseAll(typed);
    if (answer.problem !== undefined) return answer.problem;
    sessionStorage.clear();
    setLeft(answer.left);
    return undefined;
  };
  return (
    <li>
      <p className="what">Apagar tudo</p>
      {left ? (
        <p role="status" className={left.length ? "problem" : ""}>
          {left.length ? `Apaguei o resto, mas não consegui apagar ${left.join(", ")}. Estou reiniciando. Depois, tente de novo.` : "Tudo apagado. Estou reiniciando, demora cerca de um minuto."}
        </p>
      ) : (
        <>
          <p className="quiet">Apago tudo o que sei sobre você e recomeço do zero.</p>
          {!asking ? <div className="acts"><button disabled={!online} onClick={() => setAsking(true)}>Apagar tudo…</button></div> : (
            <div className="edit">
              <p>Apago de vez a memória, as notas, as conversas, os documentos, as tarefas, os projetos, os lembretes, as rotinas da casa, os programas, as melhorias que você pediu e a sua voz gravada. Não dá para desfazer: exporte antes o que quiser guardar.</p>
              <p className="quiet">Ficam as contas ligadas, os aparelhos da casa e o PIN. As cópias de segurança cifradas do servidor ainda têm tudo, até as novas ocuparem o lugar delas, em cerca de duas semanas. A cópia no PC some quando ele estiver ligado. As notas que o Obsidian já tem nos seus aparelhos ficam lá: apague-as neles.</p>
              <PinForm store={store} exists={pin} action="Apagar tudo" refuse="Cancelar" onPin={erase} onRefuse={() => setAsking(false)} />
            </div>
          )}
        </>
      )}
    </li>
  );
}
