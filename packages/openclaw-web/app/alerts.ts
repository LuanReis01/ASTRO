import type { Store } from "./store.ts";
import type { WorkerMessage } from "./sw.ts";

export type AlertsMode =
  /** Este navegador não recebe avisos. */
  | "unsupported"
  /** No iPhone, só a partir do ícone no ecrã principal. */
  | "install"
  /** A pessoa, ou o sistema, recusou. Só se muda nas definições. */
  | "denied"
  | "off" | "working" | "on";

export interface AlertsState {
  readonly mode: AlertsMode;
  readonly problem: string | undefined;
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApple = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Os avisos deste navegador: lembretes e tarefas prontas, com a página aberta ou fechada. */
export class Alerts {
  readonly #store: Store;
  readonly #speak: (text: string, id?: string) => void;
  /** Tocou-se num aviso: é para mostrar o que ele diz. */
  onOpen: (() => void) | undefined;
  readonly #watchers = new Set<() => void>();
  #state: AlertsState = { mode: "working", problem: undefined };
  #renewed = false;

  constructor(store: Store, speak: (text: string, id?: string) => void) {
    this.#store = store;
    this.#speak = speak;
    store.watch(() => void this.#renew());
  }

  readonly get = (): AlertsState => this.#state;
  readonly watch = (watcher: () => void) => {
    this.#watchers.add(watcher);
    return () => { this.#watchers.delete(watcher); };
  };

  #set(mode: AlertsMode, problem?: string): void {
    this.#state = { mode, problem };
    for (const watcher of this.#watchers) watcher();
  }

  async start(): Promise<void> {
    if (!supported()) return this.#set(isApple() ? "install" : "unsupported");
    navigator.serviceWorker.addEventListener("message", ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.kind === "open") {
        this.#store.open(data.sessionKey);
        this.onOpen?.();
      } else this.#speak(data.spoken, data.id);
    });
    try {
      await navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" });
      this.#set(Notification.permission === "denied" ? "denied" : (await this.#subscription()) ? "on" : "off");
      void this.#renew();
    } catch (error) {
      console.error(error);
      this.#set("unsupported");
    }
  }

  async #subscription(): Promise<PushSubscription | null> {
    return (await navigator.serviceWorker.ready).pushManager.getSubscription();
  }

  /** O navegador pode ter mudado de endereço desde a última vez. Uma vez por abertura chega. */
  async #renew(): Promise<void> {
    if (this.#renewed || this.#state.mode !== "on" || this.#store.get().link.kind !== "online") return;
    this.#renewed = true;
    const subscription = await this.#subscription();
    if (subscription) await this.#store.subscribeAlerts(subscription.toJSON(), false).catch((error: unknown) => console.error(error));
  }

  /** Tem de vir de um toque: sem ele, o iPhone recusa. */
  async enable(): Promise<void> {
    this.#set("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return this.#set(permission === "denied" ? "denied" : "off");
      const { pushManager } = await navigator.serviceWorker.ready;
      const applicationServerKey = bytes(await this.#store.alertsKey());
      const subscribe = () => pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const subscription = await subscribe().catch(async (error: unknown) => {
        // Uma inscrição feita com outra chave, de uma instalação anterior, impede a nova.
        const old = await pushManager.getSubscription();
        if (!old) throw error;
        await old.unsubscribe();
        return subscribe();
      });
      const { sent } = await this.#store.subscribeAlerts(subscription.toJSON(), true);
      this.#renewed = true;
      this.#set("on", sent === 0 ? "Ficou ativado, mas o aviso de teste não saiu. Veja se o ASTRO tem acesso à Internet." : undefined);
    } catch (error) {
      console.error(error);
      this.#set("off", "Não consegui ativar os avisos neste navegador.");
    }
  }

  async disable(): Promise<void> {
    this.#set("working");
    try {
      await this.#store.unsubscribeAlerts();
      await (await this.#subscription())?.unsubscribe();
      this.#set("off");
    } catch (error) {
      console.error(error);
      this.#set("on", "Não consegui desativar os avisos.");
    }
  }
}
