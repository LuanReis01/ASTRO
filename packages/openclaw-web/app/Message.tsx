import { whatsapp, type Draft } from "./drafts.ts";

/** Uma mensagem por enviar. O texto e o número ficam à vista antes de sair daqui. */
export function Message({ draft, onClose }: { draft: Draft; onClose?: () => void }) {
  const { name, phone, text } = draft;
  return (
    <section className="made" aria-label={`Mensagem${name ? ` para ${name}` : ""}`}>
      <div className="title">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" /></svg>
        <span className="name">{name ?? phone ?? "Mensagem"}</span>
        <span className="quiet">{name && phone ? `${phone}, por enviar` : "por enviar"}</span>
        {onClose && (
          <button className="icon" aria-label="Fechar" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
          </button>
        )}
      </div>
      <p className="draft">{text}</p>
      <div className="choices">
        <a className="button primary" href={whatsapp(draft)} target="_blank" rel="noreferrer">Abrir no WhatsApp</a>
      </div>
      {!phone && <p className="quiet">No WhatsApp, escolha o contato e envie.</p>}
    </section>
  );
}
