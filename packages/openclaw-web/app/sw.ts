/** Mostra os avisos, mesmo com a página fechada. Não guarda nada nem interfere com a rede. */

export interface Alert {
  readonly title: string;
  readonly text: string;
  readonly spoken: string;
  readonly id?: string;
  readonly sessionKey?: string;
}

/** O que diz às páginas abertas. */
export type WorkerMessage = { readonly kind: "alert"; readonly spoken: string; readonly id?: string | undefined } | { readonly kind: "open"; readonly sessionKey: string };

interface Page { readonly focused: boolean; focus(): Promise<unknown>; postMessage(message: WorkerMessage): void }
interface Waiting { waitUntil(work: Promise<unknown>): void }
interface WorkerEvents {
  install: Event;
  activate: Event & Waiting;
  push: Event & Waiting & { readonly data: { json(): Alert } | null };
  notificationclick: Event & Waiting & { readonly notification: Notification };
}
const scope = self as unknown as {
  addEventListener<K extends keyof WorkerEvents>(kind: K, listener: (event: WorkerEvents[K]) => void): void;
  skipWaiting(): Promise<void>;
  readonly clients: { claim(): Promise<void>; matchAll(options: object): Promise<Page[]>; openWindow(url: string): Promise<unknown> };
  readonly registration: ServiceWorkerRegistration;
};
const pages = () => scope.clients.matchAll({ type: "window", includeUncontrolled: true });

scope.addEventListener("install", () => void scope.skipWaiting());
scope.addEventListener("activate", (event) => event.waitUntil(scope.clients.claim()));

scope.addEventListener("push", (event) => {
  if (!event.data) return;
  const { title, text, spoken, id, sessionKey } = event.data.json();
  event.waitUntil((async () => {
    // O iPhone retira a autorização a quem recebe avisos e não os mostra.
    await scope.registration.showNotification(title, { body: text, icon: "icon-180.png", lang: "pt-BR", data: sessionKey });
    if (spoken) for (const page of await pages()) page.postMessage({ kind: "alert", spoken, id });
  })());
});

scope.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const sessionKey: unknown = event.notification.data;
  event.waitUntil((async () => {
    const open = await pages();
    const page = open.find((one) => one.focused) ?? open[0];
    if (!page) return scope.clients.openWindow(typeof sessionKey === "string" ? `./?ler#/${encodeURIComponent(sessionKey)}` : "./");
    if (typeof sessionKey === "string") page.postMessage({ kind: "open", sessionKey });
    return page.focus();
  })());
});
