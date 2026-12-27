/** WAV mono de 16 bits a 16 kHz, em base64, para enviar pelo WebSocket. */
export function toWavBase64(samples: Float32Array): string {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32_767, true));
  const bytes = new Uint8Array(view.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const WAV_HEADER = 44;

/**
 * Lê um WAV mono de 16 bits que ainda está a chegar e entrega-o em pedaços, na velocidade pedida.
 * Se cada pedaço fosse convertido em separado pelo navegador, ouviam-se estalidos nas junções.
 */
export class WavStream {
  readonly #rate: number;
  #waiting = new Uint8Array(0);
  /** Quanto se avança no som original por cada amostra de saída. Zero antes de ler o cabeçalho. */
  #step = 0;
  /** As últimas amostras do pedaço anterior, para continuar a curva. */
  #tail = new Float32Array(0);
  #at = 0;

  constructor(rate: number) { this.#rate = rate; }

  push(bytes: Uint8Array): Float32Array<ArrayBuffer> {
    let data = new Uint8Array(this.#waiting.length + bytes.length);
    data.set(this.#waiting);
    data.set(bytes, this.#waiting.length);
    if (!this.#step) {
      this.#waiting = data;
      if (data.length < WAV_HEADER) return new Float32Array(0);
      this.#step = new DataView(data.buffer).getUint32(24, true) / this.#rate;
      data = data.slice(WAV_HEADER);
    }
    const count = data.length >> 1;
    this.#waiting = data.slice(count * 2);
    const view = new DataView(data.buffer);
    const samples = new Float32Array(this.#tail.length + count);
    samples.set(this.#tail);
    for (let i = 0; i < count; i++) samples[this.#tail.length + i] = view.getInt16(i * 2, true) / 32_768;

    // Curva suave por quatro amostras vizinhas (Catmull-Rom). As três últimas esperam pelo pedaço seguinte.
    const out = new Float32Array(Math.max(0, Math.ceil((samples.length - 3 - this.#at) / this.#step)));
    for (let i = 0; i < out.length; i++) {
      const at = this.#at + i * this.#step;
      const k = Math.floor(at);
      const t = at - k;
      const [a, b, c, d] = [samples[k]!, samples[k + 1]!, samples[k + 2]!, samples[k + 3]!];
      out[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    }
    const next = this.#at + out.length * this.#step;
    const used = Math.min(Math.floor(next), samples.length);
    this.#tail = samples.slice(used);
    this.#at = next - used;
    return out;
  }
}

/** Volume de 0 a 1, na escala em que o ouvido o nota. */
export function loudness(samples: Float32Array): number {
  let energy = 0;
  for (const sample of samples) energy += sample * sample;
  const decibels = 10 * Math.log10(energy / samples.length + 1e-10);
  return Math.max(0, Math.min(1, (decibels + 60) / 50));
}
