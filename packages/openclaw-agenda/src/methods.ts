import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { readSubscription, type Alerts } from "./alerts.ts";

/** O que a página usa para ligar e desligar os avisos deste navegador. Só para o dono. */
export function registerMethods(api: OpenClawPluginApi, alerts: Alerts): void {
  const method = (name: string, run: (deviceId: string, params: Record<string, unknown>) => Promise<object>) =>
    api.registerGatewayMethod(name, async ({ params, client, respond }) => {
      const deviceId = client?.connect.device?.id;
      if (!deviceId) return respond(false, undefined, { code: "INVALID_REQUEST", message: "Falta identificar o dispositivo." });
      try {
        respond(true, await run(deviceId, params));
      } catch (error) {
        api.logger.warn(`astro-agenda: ${name}: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "Os avisos não estão disponíveis agora." });
      }
    }, { scope: "operator.admin" });

  method("astro.alerts.key", async () => ({ key: await alerts.publicKey() }));
  method("astro.alerts.subscribe", async (deviceId, params) => {
    const subscription = readSubscription(params["subscription"]);
    if (!subscription) throw new Error("inscrição inválida");
    await alerts.subscribe(deviceId, subscription);
    if (params["greet"] !== true) return {};
    const sent = await alerts.send({ title: "ASTRO", text: "Pronto: os avisos chegam aqui.", spoken: "" }, deviceId);
    return { sent };
  });
  method("astro.alerts.unsubscribe", async (deviceId) => { await alerts.unsubscribe(deviceId); return {}; });
}
