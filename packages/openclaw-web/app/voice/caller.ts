/** Abaixo desta semelhança é outra pessoa. Quantas mais frases se conhecem, mais se pode exigir. Ver docs/adr/0040-ouvir-enquanto-fala.md. */
const SAME = [0.2, 0.25, 0.3];
/** Acima desta é de certeza a mesma, e serve para a conhecer melhor. */
const CERTAIN = 0.5;

const length = (voice: Float32Array) => Math.hypot(...voice);

function likeness(a: Float32Array, b: Float32Array): number {
  return a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0) / (length(a) * length(b) || 1);
}

/** A voz de quem abriu a conversa. Só existe enquanto ela dura, e nunca sai da página. */
export class Caller {
  #voice: Float32Array | undefined;
  /** De quantas frases se fez. */
  #phrases = 0;

  /** Pode ser quem chamou? Na dúvida, sim: ignorar o dono é pior do que ouvir outra pessoa. */
  maybe(voice: Float32Array | undefined): boolean {
    return !voice || !this.#voice || likeness(voice, this.#voice) >= SAME[Math.min(this.#phrases, SAME.length) - 1]!;
  }

  /** Fica a conhecer esta voz. Quem diz o nome passa a ser quem se ouve. */
  learn(voice: Float32Array | undefined, named: boolean): void {
    if (!voice?.length) return;
    if (!this.#voice || named && !this.maybe(voice)) {
      this.#voice = voice.map((value) => value / length(voice));
      this.#phrases = 1;
    } else if (likeness(voice, this.#voice) >= CERTAIN) {
      this.#voice = this.#voice.map((value, i) => value + voice[i]! / length(voice));
      this.#phrases += 1;
    }
  }

  forget(): void { this.#voice = undefined; }
}
