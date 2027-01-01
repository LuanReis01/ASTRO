import { useSyncExternalStore } from "react";

/** No PC, com a janela do ASTRO encolhida a um canto: só cabem o eclipse e o que ele ouve ou diz. Um telemóvel deitado não conta. */
const SMALL = matchMedia("(max-height: 15rem) and (hover: hover)");

export const useSmall = (): boolean => useSyncExternalStore((changed) => {
  SMALL.addEventListener("change", changed);
  return () => SMALL.removeEventListener("change", changed);
}, () => SMALL.matches);
