/** Transforma as linhas do histórico do Gateway no que a página mostra. Não depende do navegador. */

export interface Entry {
  readonly id: string;
  readonly role: "user" | "assistant" | "divider";
  readonly text: string;
  /** Posição no histórico, crescente. */
  readonly seq: number;
  /** Identifica o envio que deu origem a uma mensagem da pessoa. */
  readonly sendId?: string;
  readonly stopped?: boolean;
  readonly failed?: boolean;
  /** Imagens, áudio e outros blocos que a página ainda não mostra. */
  readonly attachments: number;
  /** O Gateway cortou o texto por ser muito grande. */
  readonly truncated?: boolean;
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** Blocos internos do agente, que não são parte da resposta. */
const HIDDEN_BLOCKS = new Set(["toolCall", "toolResult", "tool_use", "tool_result", "thinking", "reasoning"]);

/** Instruções de entrega do OpenClaw. Depois de uma resposta interrompida, o fim da seguinte pode trazer só isto. */
const DELIVERY = /\[\[(?:reply_to(?:_current|:[^\]\n]*)|audio_as_voice)\]\]\s*/g;

export function readText(message: unknown): string {
  if (!isRow(message)) return "";
  const { content } = message;
  if (typeof content === "string") return content.replace(DELIVERY, "");
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((block) => (isRow(block) && block["type"] === "text" && typeof block["text"] === "string" ? [block["text"]] : []))
    .join("\n\n").replace(DELIVERY, "");
}

/** O Gateway junta às respostas avisos seus, em inglês, com o mesmo formato. Podem chegar antes da resposta verdadeira. */
export const isNotice = (message: unknown): boolean =>
  isRow(message) && Array.isArray(message["content"]) && message["content"].some((block) => isRow(block) && block["openclawStatusNotice"] === true);

const countAttachments = (content: unknown): number =>
  Array.isArray(content)
    ? content.filter((b) => isRow(b) && b["type"] !== "text" && !HIDDEN_BLOCKS.has(String(b["type"]))).length
    : 0;

export function toEntry(row: unknown): Entry | undefined {
  if (!isRow(row)) return undefined;
  const meta = isRow(row["__openclaw"]) ? row["__openclaw"] : {};
  const seq = typeof meta["seq"] === "number" ? meta["seq"] : 0;
  const id = `${String(meta["id"] ?? "")}:${seq}`;
  if (meta["kind"] === "compaction" || meta["kind"] === "reset") {
    return { id, seq, role: "divider", attachments: 0, text: meta["kind"] === "reset" ? "Conversa recomeçada" : "Conversa resumida para caber no contexto" };
  }

  // Aviso em inglês de que respondeu uma reserva. Sem uma conta ligada, apareceria em todas as respostas.
  if (isFallback(row)) return undefined;

  const role = row["role"];
  if (role !== "user" && role !== "assistant") return undefined;
  const text = readText(row).trim();
  const attachments = countAttachments(row["content"]);
  const failed = role === "assistant" && row["stopReason"] === "error";
  const stopped = isRow(row["openclawAbort"]) && row["openclawAbort"]["aborted"] === true;
  // Um passo em que o agente só chamou ferramentas não tem nada para mostrar.
  if (!text && !attachments && !failed) return undefined;

  const key = row["idempotencyKey"];
  return {
    id, seq, role, text, attachments,
    ...(role === "user" && typeof key === "string" && { sendId: key.replace(/:user$/, "") }),
    ...(stopped && { stopped }),
    ...(failed && { failed }),
    ...(meta["truncated"] === true && { truncated: true }),
  };
}

const isFallback = (row: unknown) => isRow(row) && isRow(row["openclawDeliveryMirror"]) && row["openclawDeliveryMirror"]["kind"] === "model-fallback";
/** O erro em inglês de um modelo que recusou, quando logo a seguir respondeu outro. */
const wasReplaced = (row: unknown, next: unknown) =>
  isFallback(next) && isRow(row) && row["role"] === "assistant" && /^API Error\b/.test(readText(row).trim());

export function toEntries(rows: unknown): Entry[] {
  // Uma linha do histórico pode dar origem a várias mensagens com a mesma posição.
  const seen = new Map<string, number>();
  return (Array.isArray(rows) ? rows : []).flatMap((row, at, all) => {
    if (wasReplaced(row, all[at + 1])) return [];
    const entry = toEntry(row);
    if (!entry) return [];
    const copy = seen.get(entry.id) ?? 0;
    seen.set(entry.id, copy + 1);
    return [copy ? { ...entry, id: `${entry.id}:${copy}` } : entry];
  });
}

/**
 * Junta a parte final, acabada de ler, ao que já estava carregado para trás. Se não se tocarem,
 * por a conversa ter avançado muito ou recomeçado, fica só a parte final, para não esconder um buraco.
 */
export function mergeTail(loaded: readonly Entry[], tail: readonly Entry[]): Entry[] {
  const first = tail[0];
  const fresh = new Set(tail.map((entry) => entry.id));
  if (!first || !loaded.some((entry) => fresh.has(entry.id))) return [...tail];
  return [...loaded.filter((entry) => entry.seq < first.seq), ...tail];
}

/** O texto que está a chegar pode ir à frente da leitura, ou já estar guardado como passo terminado. */
export function liveText(read: string, seen: string, last: Entry | undefined): string {
  const text = seen.startsWith(read) ? seen : read;
  return last?.role === "assistant" && last.text === text.trim() ? "" : text;
}
