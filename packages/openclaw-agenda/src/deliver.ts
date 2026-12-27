import type { Agenda, Notice } from "./agenda.ts";
import type { Alert } from "./alerts.ts";
import { when } from "./words.ts";

/** O que a entrega precisa do OpenClaw. */
export interface Host {
  /** Escreve na conversa e devolve onde ficou, ou nada se não há conversa nenhuma. */
  post(notice: Notice, body: string): Promise<string | undefined>;
  /** Cumpre um pedido numa conversa à parte, sem ninguém a acompanhar. */
  work(notice: Notice, signal: AbortSignal): Promise<{ readonly text: string; readonly external: boolean }>;
  /** Avisa os dispositivos, mesmo com a página fechada. */
  alert(alert: Alert): Promise<unknown>;
  readonly warn: (message: string) => void;
}

const MAX_ATTEMPTS = 3;
/** Atraso a partir do qual vale a pena dizer para quando era. */
const LATE_MS = 5 * 60_000;

const alertFor = ({ kind, content }: Notice) => (kind === "reminder"
  ? { title: "Lembrete", text: content, spoken: `Lembrete: ${content}.` }
  : { title: "Tarefa pronta", text: content, spoken: `Terminei a tarefa agendada: ${content}. O resultado está na conversa.` });

export function createDelivery(agenda: Agenda, zone: string, host: Host, now: () => number = Date.now) {
  const late = ({ dueAt }: Notice) => (now() - dueAt.getTime() > LATE_MS ? ` (era para ${when(dueAt, zone)})` : "");

  /** Entrega o que houver. Um erro deixa o aviso por entregar, para a próxima volta. */
  async function drain(kind: Notice["kind"], bodyOf: (notice: Notice) => Promise<{ body: string; external: boolean }>, signal: AbortSignal) {
    const tried = new Set<string>();
    while (!signal.aborted) {
      const notice = await agenda.take(kind);
      if (!notice || tried.has(notice.id)) return;
      tried.add(notice.id);
      const { body, external } = await bodyOf(notice);
      const sessionKey = await host.post(notice, body).catch((error: unknown) => {
        host.warn(`o aviso ${notice.id} não ficou na conversa: ${String(error)}`);
        if (notice.attempts < MAX_ATTEMPTS) throw error;
        return undefined;
      });
      await agenda.settle(notice.id, { body, sessionKey, external });
      // Já está na conversa: se o aviso se perder, não se repete a entrega.
      await host.alert({ ...alertFor(notice), sessionKey }).catch((error: unknown) => host.warn(`aviso não enviado: ${String(error)}`));
    }
  }

  return {
    reminders: (signal: AbortSignal) =>
      drain("reminder", async (notice) => ({ body: `⏰ **Lembrete:** ${notice.content}${late(notice)}`, external: false }), signal),

    tasks: (signal: AbortSignal) =>
      drain("task", async (notice) => {
        const title = `🗓️ **Tarefa agendada:** ${notice.content}${late(notice)}`;
        try {
          const { text, external } = await host.work(notice, signal);
          return { body: `${title}\n\n${text}`, external };
        } catch (error) {
          host.warn(`a tarefa ${notice.id} falhou: ${String(error)}`);
          if (notice.attempts < MAX_ATTEMPTS || signal.aborted) throw error;
          return { body: `${title}\n\nNão consegui fazer esta tarefa. Tentei ${notice.attempts} vezes.`, external: false };
        }
      }, signal),
  };
}
