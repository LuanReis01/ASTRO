/** O que o ASTRO fez, em palavras que a pessoa lê. `notice` é um aviso que lhe deu. */
export interface Deed { readonly kind: "action" | "notice"; readonly what: string }
type Listener = (deed: Deed) => void;

/** Cada plugin leva a sua cópia deste módulo, por isso quem guarda o diário fica no processo. */
const KEY = Symbol.for("astro.policy.diary");
const shared = globalThis as { [KEY]?: Listener | undefined };

export function onDeed(listener: Listener | undefined): void { shared[KEY] = listener; }
export function noteDeed(what: string, kind: Deed["kind"] = "action"): void { shared[KEY]?.({ kind, what }); }
