/** Sem chegar som durante este tempo, a ligação morreu. */
const SILENT_SOUND_MS = 6_000;

/**
 * O som de uma frase, a chegar. Se a rede morrer a meio, a ligação pode ficar aberta e calada: sem este limite, a voz
 * ficava presa nessa frase e não dizia as seguintes.
 */
export async function fetchStream(address: string, signal: AbortSignal, silentMs = SILENT_SOUND_MS): Promise<ReadableStream<Uint8Array>> {
  const stop = new AbortController();
  let timer = setTimeout(() => stop.abort(), silentMs);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), silentMs);
  };
  signal.addEventListener("abort", () => stop.abort(), { once: true });
  try {
    const response = await fetch(address, { signal: stop.signal });
    if (!response.ok || !response.body) throw new Error(`a voz respondeu ${response.status}`);
    alive();
    const reader = response.body.getReader();
    return new ReadableStream({
      async pull(out) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            clearTimeout(timer);
            return out.close();
          }
          alive();
          out.enqueue(value);
        } catch (error) {
          clearTimeout(timer);
          out.error(error);
        }
      },
      cancel: () => stop.abort(),
    });
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}
