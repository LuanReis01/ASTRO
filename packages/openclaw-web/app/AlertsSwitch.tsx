import { useSyncExternalStore } from "react";
import type { Alerts } from "./alerts.ts";

export function AlertsSwitch({ alerts, online }: { alerts: Alerts; online: boolean }) {
  const { mode, problem } = useSyncExternalStore(alerts.watch, alerts.get);
  if (mode === "unsupported") return null;
  return (
    <section className="alerts" aria-label="Avisos">
      {mode === "install" && <p className="quiet">Para receber lembretes no iPhone, abra esta página no Safari, toque em Compartilhar, depois em “Adicionar à Tela de Início”, e abra o ASTRO pelo ícone. Pelo Brave não funciona.</p>}
      {mode === "denied" && <p className="quiet">Os avisos estão bloqueados. Autorize as notificações desta página nos ajustes do navegador ou do celular.</p>}
      {(mode === "off" || mode === "working") && (
        <button disabled={mode === "working" || !online} onClick={() => void alerts.enable()}>Receber avisos aqui</button>
      )}
      {mode === "on" && (
        <p className="quiet">Os lembretes chegam a este dispositivo. <button className="link" disabled={!online} onClick={() => void alerts.disable()}>Desativar</button></p>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}
