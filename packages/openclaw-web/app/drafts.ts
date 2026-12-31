/** Uma mensagem que o ASTRO deixou pronta. Quem a envia é a pessoa, no WhatsApp. Não depende do navegador. */
export interface Draft {
  readonly id: string;
  readonly text: string;
  readonly name?: string;
  /** Com o indicativo do país. Sem ele, o WhatsApp pergunta a quem enviar. */
  readonly phone?: string;
  readonly runId?: string;
  readonly at: number;
}

/** O endereço oficial do WhatsApp para abrir uma conversa com o texto já escrito. */
export const whatsapp = ({ phone, text }: Draft): string => `https://wa.me/${phone?.replace(/\D/g, "") ?? ""}?text=${encodeURIComponent(text)}`;
