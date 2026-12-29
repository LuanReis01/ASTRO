import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const COMPONENTS: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  // Uma imagem de fora podia levar dados da conversa no endereço, por isso só se mostra a ligação.
  img: ({ src, alt }) => <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer">{alt || "imagem"}</a>,
  table: ({ children }) => <div className="wide"><table>{children}</table></div>,
};

export const Rich = memo(({ text }: { text: string }) => (
  <div className="rich"><Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>{text}</Markdown></div>
));
