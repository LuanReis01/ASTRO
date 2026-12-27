import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Store } from "./store.ts";
import { Voice } from "./voice/voice.ts";
import "./app.css";

const store = new Store();
const voice = new Voice(store);
void store.start();
voice.restore();
createRoot(document.getElementById("root")!).render(<StrictMode><App store={store} voice={voice} /></StrictMode>);
