/** Prepara o que a pessoa escolheu para enviar. As fotos saem daqui pequenas e sem o local onde foram tiradas. */

/** Um documento guardado no ASTRO. */
export interface Doc {
  readonly id: string;
  readonly name: string;
  readonly kind: "pdf" | "photo" | "word" | "excel";
  readonly pages: number;
  /** O envio que o levou. */
  readonly sendId?: string;
  /** Só nos que o ASTRO fez, com a resposta em que apareceu. */
  readonly made?: { readonly runId?: string; readonly version: number; readonly at: number; readonly mimeType: string };
}

/** Um ficheiro escolhido para a próxima mensagem. */
export interface Attached {
  readonly key: string;
  readonly name: string;
  readonly doc?: Doc;
  readonly problem?: string;
}

export const MAX_FILES = 5;
const OFFICE = "application/vnd.openxmlformats-officedocument";
// O iPhone guia-se pelo tipo e o PC pela extensão.
export const ACCEPT = `image/*,application/pdf,.docx,.docm,.xlsx,.xlsm,${OFFICE}.wordprocessingml.document,${OFFICE}.spreadsheetml.sheet`;
const MAX_FILE = 20 * 1024 * 1024;
/** Chega para ler um papel fotografado. */
const SIDE = 2000;
const QUALITY = 0.85;

const PROBLEMS: Readonly<Record<string, string>> = {
  type: "Só consigo ler PDF, Word, Excel e fotos.",
  old: "Este formato do Office é antigo. Salve como .docx ou .xlsx e envie de novo.",
  size: "É grande demais: um arquivo pode ter até 20 MB.",
  password: "Este arquivo tem senha. Envie uma cópia sem senha.",
  damaged: "Não consegui abrir este arquivo. Ele pode estar danificado.",
  photo: "Não consegui abrir esta foto. Envie em JPEG ou PNG.",
  busy: "Ainda estou recebendo outros arquivos. Tente de novo daqui a pouco.",
};
export const NOT_SENT = "Não consegui enviar este arquivo. Tente de novo.";

/** Um motivo que se pode explicar à pessoa. */
export class FileProblem extends Error {
  constructor(reason: string) { super(PROBLEMS[reason] ?? NOT_SENT); }
}

/** Volta a desenhar a foto: fica direita, mais leve e sem os dados escondidos do telemóvel. */
async function shrink(file: File): Promise<Blob> {
  const picture = await createImageBitmap(file).catch(() => { throw new FileProblem("photo"); });
  const scale = Math.min(1, SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext("2d")!;
  // O JPEG não tem transparência, e sem isto o fundo ficava preto.
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", QUALITY));
  if (!small) throw new FileProblem("photo");
  return small;
}

export async function prepare(file: File): Promise<Blob> {
  if (file.type.startsWith("image/")) return shrink(file);
  if (file.type !== "application/pdf" && !/\.(?:pdf|doc[xm]?|xls[xm]?)$/i.test(file.name)) throw new FileProblem("type");
  if (file.size > MAX_FILE) throw new FileProblem("size");
  return file;
}

/** O que se pergunta quando a pessoa só envia o ficheiro. */
export function defaultRequest(docs: readonly Doc[]): string {
  if (docs.length > 1) return "Veja estes arquivos e me diga o principal.";
  return docs[0]?.kind === "photo" ? "O que você vê nesta foto?" : "Resuma este documento.";
}
