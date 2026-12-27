import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Alerts } from "./alerts.ts";
import { App } from "./App.tsx";
import { Store } from "./store.ts";
import { Training } from "./voice/training.ts";
import { Voice } from "./voice/voice.ts";
import "./app.css";

const store = new Store();
const voice = new Voice(store);
const training = new Training(store);
const alerts = new Alerts(store, (text) => voice.announce(text));
void store.start();
void alerts.start();
voice.restore();
createRoot(document.getElementById("root")!).render(<StrictMode><App store={store} voice={voice} training={training} alerts={alerts} /></StrictMode>);
