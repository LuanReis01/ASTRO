import { useEffect, useRef, useState, type FormEvent } from "react";
import type { HomeLink } from "./store.ts";

/** O código vem em linhas de zeros e uns. As câmeras pedem fundo claro e uma margem à volta. */
function Qr({ rows }: { rows: readonly string[] }) {
  const margin = 4;
  const size = rows.length + margin * 2;
  const path = rows.map((row, y) => [...row.matchAll(/1+/g)].map((run) => `M${run.index + margin} ${y + margin}h${run[0].length}v1h-${run[0].length}z`).join("")).join("");
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Código QR para ler com o Smart Life" shapeRendering="crispEdges">
      <path className="paper" d={`M0 0h${size}v${size}h-${size}z`} />
      <path className="ink" d={path} />
    </svg>
  );
}

/** O que só a pessoa pode fazer para ligar uma conta. O que ela escreve vai direto para a VM, fora da conversa. */
export function HomeLinkCard({ link, onAnswer, onClose }: {
  link: HomeLink;
  onAnswer: (input: Record<string, string>) => void;
  onClose: () => void;
}) {
  const { account, step, problem, qr, found } = link;
  const box = useRef<HTMLElement>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, [step]);
  useEffect(() => setAsked(false), [link]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAsked(true);
    onAnswer(Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value)])));
  };
  const close = <button type="button" onClick={onClose}>{step === "done" ? "Fechar" : "Cancelar"}</button>;

  return (
    <section ref={box} className="approval link" aria-labelledby="home-link">
      <h2 id="home-link">{account === "smartlife" ? "Ligar o Smart Life" : "Ligar a Alexa"}</h2>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {step === "code" && (
        <form onSubmit={submit}>
          <p>No celular, abra o Smart Life e vá em Eu, engrenagem, Conta e segurança, Código do usuário.</p>
          <label>Código do usuário<input name="userCode" required autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
          <div className="choices">{close}<button className="primary" disabled={asked}>Continuar</button></div>
        </form>
      )}
      {step === "scan" && qr && (
        <form onSubmit={submit}>
          <p>Na tela principal do Smart Life, toque em +, depois em Ler, aponte para este código e confirme no celular.</p>
          <Qr rows={qr} />
          <p className="quiet">Está no celular? Abra esta conversa em outra tela para poder ler o código.</p>
          <div className="choices">{close}<button className="primary" disabled={asked}>Já confirmei</button></div>
        </form>
      )}
      {step === "login" && (
        <form onSubmit={submit}>
          <p>A conta Amazon precisa da verificação em duas etapas com um aplicativo de autenticação. Códigos por SMS não servem.</p>
          <label>E-mail da Amazon<input name="username" type="email" required autoComplete="off" /></label>
          <label>Senha da Amazon<input name="password" type="password" required autoComplete="off" /></label>
          <label>Código de 6 algarismos do aplicativo<input name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" required autoComplete="one-time-code" /></label>
          <p className="quiet">A senha fica guardada na sua VM, porque a ligação precisa dela. Não passa pela conversa nem pela IA.</p>
          <div className="choices">{close}<button className="primary" disabled={asked}>Ligar</button></div>
        </form>
      )}
      {step === "working" && <p className="thinking" role="status">{account === "smartlife" ? "Falando com o Smart Life…" : "Entrando na Amazon. Pode levar um minuto…"}</p>}
      {step === "done" && (
        <>
          <p role="status">{found?.length ? `Pronto. Encontrei: ${found.join(", ")}.` : "A conta ficou ligada, mas não encontrei aparelhos nela."}</p>
          <div className="choices">{close}</div>
        </>
      )}
    </section>
  );
}
