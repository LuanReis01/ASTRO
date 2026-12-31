/** Conta ao PC o que se passa na conversa falada, para ele o mostrar no topo do ecrã com esta janela tapada. */
import { isPhone } from "./phone.ts";
import type { Store } from "./store.ts";
import type { Voice, VoiceState } from "./voice/voice.ts";

export interface Shown { readonly mode: "" | "hearing" | "thinking" | "speaking" | "asks"; readonly text: string }
const NONE: Shown = { mode: "", text: "" };
/** O PC esconde o que deixa de ser repetido. */
const REPEAT_MS = 20_000;

export const ASKS = "Diga “eu autorizo” ou “eu recuso”";

/** Com a página à frente já se vê o eclipse. À espera do nome, não há nada para mostrar. */
export function shownOf({ mode, asks, line }: VoiceState, front: boolean): Shown {
  if (front) return NONE;
  if (mode === "hearing") return { mode, text: "Ouvindo…" };
  if (asks) return { mode: "asks", text: ASKS };
  if (mode === "thinking") return { mode, text: line ? `“${line}”` : "Pensando…" };
  if (mode === "speaking") return line ? { mode, text: line } : NONE;
  return NONE;
}

export function startIsland(store: Store, voice: Voice): void {
  // O telemóvel pode estar longe do PC.
  if (isPhone()) return;
  let last = NONE;
  const send = (again = false) => {
    if (store.get().link.kind !== "online") return;
    const now = shownOf(voice.get(), document.hasFocus());
    if (!again && now.mode === last.mode && now.text === last.text) return;
    last = now;
    store.showOnPc(now);
  };
  voice.watch(() => send());
  addEventListener("focus", () => send());
  addEventListener("blur", () => send());
  setInterval(() => { if (last.mode !== "") send(true); }, REPEAT_MS);
}
