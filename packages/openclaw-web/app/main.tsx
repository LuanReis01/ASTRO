import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Alerts } from "./alerts.ts";
import { App, openFromAlert } from "./App.tsx";
import { Fresh, nothingTyped } from "./fresh.ts";
import { Store } from "./store.ts";
import { fitKeyboard } from "./viewport.ts";
import { Enrol } from "./voice/enrol.ts";
import { Training } from "./voice/training.ts";
import { Voice } from "./voice/voice.ts";
import "./app.css";

openFromAlert();
fitKeyboard();
const store = new Store();
const voice = new Voice(store);
const training = new Training(store);
const enrol = new Enrol(store);
const alerts = new Alerts(store, (text) => voice.announce(text));
const fresh = new Fresh(() => {
  const { run, outgoing, attached } = store.get();
  return ["off", "waiting", "blocked", "elsewhere"].includes(voice.get().mode) && !run && !outgoing.length && !attached.length
    && ["ready", "done"].includes(training.get().kind) && ["ready", "done"].includes(enrol.get().kind) && nothingTyped();
});
let link = store.get().link.kind;
store.watch(() => {
  const before = link;
  link = store.get().link.kind;
  if (link === "online" && before !== "online") void fresh.check();
});
void store.start();
void alerts.start();
voice.restore();
createRoot(document.getElementById("root")!).render(<StrictMode><App store={store} voice={voice} training={training} enrol={enrol} alerts={alerts} /></StrictMode>);
