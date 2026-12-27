import type { GatewayBrowserDeviceIdentity, GatewayBrowserDeviceTokenRecord } from "@openclaw/gateway-client/browser";

export type PairingFailure = "expired" | "declined" | "busy" | "unavailable";
export type PairingResult =
  | { readonly kind: "approved"; readonly token: GatewayBrowserDeviceTokenRecord }
  | { readonly kind: "failed"; readonly reason: PairingFailure };

interface Answer {
  readonly status?: "pending" | "approved" | "rejected" | "expired";
  readonly requestId?: string;
  readonly command?: string;
  readonly deviceToken?: string;
  readonly scopes?: string[];
}

const PATH = "/__openclaw__/browser-pair";
const POLL_MS = 2000;

/** O mesmo pedido que a página do OpenClaw faz em "Pair this browser". Não está documentado: os testes confirmam-no. */
async function ask(identity: GatewayBrowserDeviceIdentity, action: "start" | "collect", signal: AbortSignal, requestId?: string) {
  const { deviceId, publicKey } = identity;
  const signature = await identity.sign(["openclaw-browser-pair-v1", action, deviceId, requestId ?? ""].join("\n"));
  const response = await fetch(`${PATH}/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId, publicKey, signature, requestId }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  return { status: response.status, ok: response.ok, body: await response.json() as Answer };
}

const failed = (reason: PairingFailure): PairingResult => ({ kind: "failed", reason });

/** Pede um código, mostra-o e espera que o dono o aprove na VM. */
export async function pairBrowser(
  identity: GatewayBrowserDeviceIdentity,
  onCode: (code: string) => void,
  signal: AbortSignal,
): Promise<PairingResult> {
  const started = await ask(identity, "start", signal).catch(() => undefined);
  const { requestId, command } = started?.ok ? started.body : {};
  const code = command?.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0];
  if (!requestId || !code) return failed(started?.status === 429 ? "busy" : "unavailable");
  onCode(code);

  while (!signal.aborted) {
    await new Promise((ok) => setTimeout(ok, POLL_MS));
    // Uma falha de rede não gasta o código: volta a perguntar.
    const answer = await ask(identity, "collect", signal, requestId).catch(() => undefined);
    if (answer?.status === 404 || answer?.body.status === "expired") return failed("expired");
    if (answer?.body.status === "rejected") return failed("declined");
    if (answer?.ok && answer.body.status === "approved" && answer.body.deviceToken) {
      return { kind: "approved", token: { token: answer.body.deviceToken, scopes: answer.body.scopes ?? [] } };
    }
  }
  return failed("unavailable");
}

/** O servidor só atende aqui os aparelhos da conta Tailscale do dono. Sem `code`, só diz se é o caso. */
export async function enter(code?: string): Promise<boolean> {
  const response = await fetch("entrar", { method: "POST", body: JSON.stringify({ code }), signal: AbortSignal.timeout(25_000) }).catch(() => undefined);
  return response?.ok === true;
}
