import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Store } from "./store.ts";
import "./app.css";

const store = new Store();
void store.start();
createRoot(document.getElementById("root")!).render(<StrictMode><App store={store} /></StrictMode>);
