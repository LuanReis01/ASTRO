import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { ask } from "@astro/voice/client";

/** Um minuto de áudio em WAV, mono a 16 kHz, com folga. A página corta aos 30 segundos. */
const MAX_BYTES = 2 * 1024 * 1024;
/** Os identificadores só servem até o pedido chegar ao modelo. */
const MAX_REMEMBERED = 50;

const SPOKEN = "Esta mensagem foi dita em voz alta e transcrita, por isso pode ter erros de reconhecimento. "
  + "A resposta vai ser ouvida: siga as regras de “Quando a conversa é por voz”.";

/** Dá ouvidos à página: transcreve na própria VM e avisa o modelo de que a conversa é falada. */
export function registerVoice(api: OpenClawPluginApi, socket: string): void {
  const spoken = new Set<string>();

  api.registerGatewayMethod("astro.voice.hear", async ({ params, respond }) => {
    const { audio, sendId } = params;
    if (typeof audio !== "string" || typeof sendId !== "string" || sendId.length > 100 || audio.length > MAX_BYTES * 4 / 3) {
      return respond(false, undefined, { code: "INVALID_REQUEST", message: "Áudio inválido ou longo demais." });
    }
    try {
      const text = (await ask(socket, "/transcrever", Buffer.from(audio, "base64"))).toString("utf8").trim();
      spoken.add(sendId);
      for (const oldest of spoken) {
        if (spoken.size <= MAX_REMEMBERED) break;
        spoken.delete(oldest);
      }
      respond(true, { text });
    } catch (error) {
      // O registo não leva o que foi dito.
      api.logger.warn(`astro-web: ${error instanceof Error ? error.message : String(error)}`);
      respond(false, undefined, { code: "UNAVAILABLE", message: "O serviço de voz não respondeu." });
    }
  }, { scope: "operator.write" });

  // O identificador do envio é também o da resposta que ele desencadeia.
  api.on("before_prompt_build", (_event, { runId }) =>
    runId !== undefined && spoken.has(runId) ? { prependContext: SPOKEN } : undefined);
}
