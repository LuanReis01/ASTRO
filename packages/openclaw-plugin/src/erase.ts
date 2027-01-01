import { closeSync, fsyncSync, openSync } from "node:fs";
import { erase } from "@astro/policy";

interface Steps {
  /** Interrompe as respostas e os trabalhos a decorrer, que ainda podiam escrever. */
  readonly abort: () => Promise<void>;
  readonly dispatch: (method: string) => Promise<unknown>;
  /** Este ficheiro manda apagar as conversas no próximo arranque. */
  readonly marker: string;
}

/**
 * Apaga tudo o que o ASTRO sabe da pessoa. As conversas só se apagam com o OpenClaw parado: apagá-las por dentro
 * deixa cópias no disco. Aqui fica o pedido, e quem o cumpre é o `apagar-conversas.sh`, antes do arranque seguinte.
 * Devolve o que não conseguiu apagar. Se a memória falhar, não apaga mais nada.
 */
export async function eraseAll({ abort, dispatch, marker }: Steps): Promise<string[]> {
  await abort();
  await erase("memory");
  const left: string[] = [];
  const attempt = async (what: string, run: () => Promise<unknown> | unknown) => { try { await run(); } catch { left.push(what); } };
  await attempt("os documentos", () => erase("documents"));
  await attempt("as notas", () => erase("notes"));
  await attempt("o treino da sua voz", () => dispatch("astro.voice.personal.forget"));
  await attempt("a voz que autoriza", () => dispatch("astro.voice.owner.forget"));
  await attempt("as conversas", () => {
    const file = openSync(marker, "w", 0o600);
    fsyncSync(file);
    closeSync(file);
  });
  return left;
}
