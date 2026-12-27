import { Mark } from "./Logo.tsx";
import type { PairingFailure } from "./pairing.ts";
import type { Link } from "./store.ts";

const FAILED: Readonly<Record<PairingFailure, string>> = {
  expired: "O código passou da validade de 10 minutos.",
  declined: "O pedido foi recusado no servidor.",
  busy: "Foram pedidos códigos demais. Espere um minuto e tente de novo.",
  unavailable: "O servidor não respondeu. Veja se o Tailscale está ativado neste dispositivo.",
};

export function Pairing({ link, onPair }: { link: Extract<Link, { kind: "unpaired" | "pairing" }>; onPair: () => void }) {
  const code = link.kind === "pairing" ? link.code : undefined;
  return (
    <main className="gate">
      <Mark />
      <h1>Conectar este dispositivo</h1>
      {code ? (
        <>
          <p>No servidor do ASTRO, rode este comando e confirme que o código é o mesmo:</p>
          <p className="command"><code>sudo astro aprovar {code}</code></p>
          <p className="quiet" role="status">Esperando a aprovação. Deixe esta página aberta; o código vale por 10 minutos.</p>
        </>
      ) : (
        <>
          {link.kind === "unpaired" && link.failure && <p className="problem" role="alert">{FAILED[link.failure]}</p>}
          <p>O ASTRO só conversa com dispositivos aprovados por você. Isto se faz uma única vez em cada navegador.</p>
          <button className="primary" disabled={link.kind === "pairing"} onClick={onPair}>
            {link.kind === "pairing" ? "Pedindo o código…" : link.failure ? "Pedir outro código" : "Pedir código"}
          </button>
        </>
      )}
    </main>
  );
}
