/** Num telemóvel, uma página escondida ou com o ecrã apagado não ouve nem fala. */
export const isPhone = (): boolean => matchMedia("(hover: none)").matches;
export const isHidden = (): boolean => document.visibilityState !== "visible";

/** Espera que a página volte a estar à vista. */
export const shown = (signal: AbortSignal): Promise<void> => new Promise((ok) => {
  if (!isHidden() || signal.aborted) return ok();
  const done = () => {
    if (isHidden() && !signal.aborted) return;
    document.removeEventListener("visibilitychange", done);
    ok();
  };
  document.addEventListener("visibilitychange", done);
  signal.addEventListener("abort", done, { once: true });
});
