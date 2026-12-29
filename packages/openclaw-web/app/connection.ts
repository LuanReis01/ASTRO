import {
  ConnectErrorDetailCodes, GATEWAY_CLIENT_CAPS, GATEWAY_CLIENT_IDS, GATEWAY_CLIENT_MODES, GatewayBrowserDeviceAuthLifecycle,
  GatewayProtocolClient, GatewayProtocolRequestError, PROTOCOL_VERSION, resolveGatewayStartupRetryAfterMs, shouldPauseGatewayReconnect,
  type ConnectParams, type EventFrame, type GatewayBrowserDeviceAuthPlan,
} from "@openclaw/gateway-client/browser";
import { asIdentity, loadDevice, saveToken } from "./device.ts";

/**
 * Acesso total, porque o Gateway só reconhece o dono com `operator.admin`, e sem isso a memória
 * não está disponível. Ficam de fora as permissões que a página não usa.
 */
export const SCOPES = ["operator.read", "operator.write", "operator.approvals", "operator.admin"];

const CLIENT: ConnectParams["client"] = {
  id: GATEWAY_CLIENT_IDS.WEBCHAT_UI,
  displayName: "ASTRO Web",
  version: "0.1.0",
  platform: "web",
  mode: GATEWAY_CLIENT_MODES.WEBCHAT,
};

const UNPAIRED: ReadonlySet<string> = new Set([
  ConnectErrorDetailCodes.AUTH_REQUIRED, ConnectErrorDetailCodes.AUTH_UNAUTHORIZED, ConnectErrorDetailCodes.AUTH_TOKEN_MISSING,
  ConnectErrorDetailCodes.AUTH_TOKEN_MISMATCH, ConnectErrorDetailCodes.AUTH_DEVICE_TOKEN_MISMATCH,
  ConnectErrorDetailCodes.AUTH_SCOPE_MISMATCH, ConnectErrorDetailCodes.PAIRING_REQUIRED,
  ConnectErrorDetailCodes.PAIRING_REJECTED, ConnectErrorDetailCodes.PAIRING_EXPIRED,
]);

export interface Listener {
  online(): void;
  offline(): void;
  /** O Gateway já não reconhece este navegador. */
  unpaired(): void;
  /** Tentar de novo não resolve. */
  refused(reason: string): void;
  event(frame: EventFrame): void;
  /** Perderam-se eventos: é preciso ler tudo outra vez. */
  gap(): void;
}

const detailCode = (error: GatewayProtocolRequestError): string => {
  const details = error.details as { code?: unknown } | undefined;
  return typeof details?.code === "string" ? details.code : "";
};

/** O Gateway dá sinal de vida a cada 30 segundos. */
const SILENT_MS = 45_000;
const LOOK_MS = 10_000;
const ANSWER_MS = 4_000;

export class Connection {
  readonly #client: GatewayProtocolClient<GatewayBrowserDeviceAuthPlan>;
  readonly #listener: Listener;
  #checking: Promise<void> | undefined;
  #heard = Date.now();
  #watching: ReturnType<typeof setInterval> | undefined;

  constructor(listener: Listener) {
    this.#listener = listener;
    const auth = new GatewayBrowserDeviceAuthLifecycle({
      loadIdentity: async () => asIdentity(await loadDevice()),
      tokenStore: {
        load: async () => (await loadDevice()).token ?? null,
        store: ({ token, scopes }) => saveToken({ token, scopes }),
        clear: () => saveToken(undefined),
      },
    });

    this.#client = new GatewayProtocolClient<GatewayBrowserDeviceAuthPlan>({
      createSocket: (handlers) => {
        const socket = new WebSocket(new URL("/", location.href.replace(/^http/, "ws")));
        socket.onopen = () => handlers.open();
        socket.onmessage = ({ data }) => handlers.message(String(data));
        socket.onclose = ({ code, reason }) => handlers.close(code, reason);
        socket.onerror = () => handlers.error(new Error("falha na ligação"));
        return {
          isOpen: () => socket.readyState === WebSocket.OPEN,
          send: (data) => socket.send(data),
          // O cliente fecha com 1008 quando o Gateway não responde, e o navegador só aceita 1000 ou 3000 a 4999.
          // Sem a troca, dá erro e a página nunca volta a tentar.
          close: (code, reason) => socket.close(code === undefined || code === 1000 || code >= 3000 ? code : 4008, reason),
        };
      },
      createRequestId: () => crypto.randomUUID(),
      buildConnectPlan: ({ nonce, challengeTs }) =>
        auth.buildPlan({ client: CLIENT, role: "operator", defaultScopes: SCOPES, nonce, challengeTs: challengeTs ?? null }),
      buildConnectParams: ({ scopes, device, auth: credentials }): ConnectParams => ({
        minProtocol: PROTOCOL_VERSION,
        maxProtocol: PROTOCOL_VERSION,
        client: CLIENT,
        role: "operator",
        scopes,
        caps: [
          GATEWAY_CLIENT_CAPS.APPROVALS, GATEWAY_CLIENT_CAPS.PLUGIN_APPROVALS, GATEWAY_CLIENT_CAPS.CHAT_ONLY_ASSISTANT_TEXT,
          GATEWAY_CLIENT_CAPS.HELLO_HEALTH_ON_DEMAND, GATEWAY_CLIENT_CAPS.HELLO_PRESENCE_SELF, GATEWAY_CLIENT_CAPS.HEALTH_SUMMARY,
          // Ainda não há formulários: o ASTRO pergunta no próprio texto.
          GATEWAY_CLIENT_CAPS.NO_QUESTION_INPUT,
        ],
        locale: "pt-BR",
        ...(device && { device }),
        ...(credentials && { auth: credentials }),
      }),
      onConnectHello: (hello, { plan }) => auth.acceptHello(hello, plan),
      onHello: () => { this.#heard = Date.now(); listener.online(); },
      onActivity: () => { this.#heard = Date.now(); },
      onConnectFailure: (error) => {
        const decision = { closeCode: 4008, closeReason: "connect failed", error };
        const wait = resolveGatewayStartupRetryAfterMs(error);
        if (wait !== undefined && wait !== null) return { ...decision, reconnectDelayMs: wait };
        const code = detailCode(error);
        if (UNPAIRED.has(code)) {
          listener.unpaired();
          return { ...decision, stop: true };
        }
        if (shouldPauseGatewayReconnect({ details: error.details, protocolMismatchIsTerminal: true, clientVersionMismatchIsTerminal: true })) {
          listener.refused(code || error.message);
          return { ...decision, stop: true };
        }
        return decision;
      },
      resolveClose: ({ connectFailure }) => ({
        retry: true,
        notify: true,
        ...(connectFailure?.reconnectDelayMs !== undefined && { reconnectDelayMs: connectFailure.reconnectDelayMs }),
      }),
      onClose: () => listener.offline(),
      onEvent: (frame) => listener.event(frame),
      onGap: () => listener.gap(),
      onCallbackError: (label, error) => console.error(label, error),
      handshake: { mode: "require-challenge", timeoutMs: 15_000 },
      reconnect: { initialMs: 500, multiplier: 1.8, maxMs: 10_000 },
      requestTimeoutMs: 30_000,
    });
  }

  start(): void {
    this.#client.start();
    // Uma ligação pode morrer sem aviso, e a página continuava a dizer que estava ligada.
    this.#watching ??= setInterval(() => { if (this.#client.connected && Date.now() - this.#heard > SILENT_MS) void this.check(); }, LOOK_MS);
  }

  request<T>(method: string, params: object, timeoutMs?: number): Promise<T> {
    return this.#client.request<T>(method, params, timeoutMs === undefined ? undefined : { timeoutMs });
  }

  /** Larga esta ligação e abre outra. */
  renew(): void { this.#client.closeSocket(4000, "renovar"); }

  /** O telemóvel corta a ligação com o ecrã apagado, às vezes sem avisar. Confirma-a ao voltar. */
  check(): Promise<void> { return this.#checking ??= this.#check().finally(() => { this.#checking = undefined; }); }

  async #check(): Promise<void> {
    if (this.#client.connecting) return;
    if (!this.#client.connected) {
      // Não espera pela próxima tentativa.
      this.#client.stop();
      return this.#client.start();
    }
    try {
      await this.request("sessions.list", { limit: 1 }, ANSWER_MS);
    } catch {
      // Fechá-la era esperar por uma despedida que já não chega. Larga-se, e abre-se logo outra.
      this.#client.stop();
      this.#listener.offline();
      this.#client.start();
    }
  }
}
