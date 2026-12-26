import { lstatSync } from "node:fs";

/**
 * O travão está ativo quando o ficheiro existe. Só a certeza de que não existe
 * o desativa: qualquer outro erro de leitura conta como ativo.
 */
export function isBrakeEngaged(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}
