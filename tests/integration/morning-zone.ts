/** Um fuso onde agora são `hour` horas. */
export function zoneAt(hour: number): string {
  const ahead = ((hour - new Date().getUTCHours() + 36) % 24) - 12;
  return ahead === 0 ? "Etc/GMT" : `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`;
}

/** Um fuso onde agora são 9 horas, para o que é da manhã poder correr a qualquer hora do dia. */
export const morningZone = (): string => zoneAt(9);
