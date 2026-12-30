import { isPhone } from "./phone.ts";

/** Fala de onde a pessoa está. "Daqui a 20 minutos" não. */
const HERE = /\b(?:daqui(?! a\b)|aqui perto|aqui (?:na|a) volta|perto (?:de mim|daqui)|por perto|por aqui|(?:n?est[ae]|n?ess[ae]) (?:zona|cidade|regiao)|onde (?:e que )?(?:eu )?(?:estou|to)\b|minha localizacao|me localiz\w+|localiza-me|mais (?:perto|proxim[oa]s?)|proxim[oa]s? de mim)/;
/** Num telemóvel pode estar longe de casa: estes pedidos também dependem de onde está. */
const OUTSIDE = /\b(?:vai chover|chove|chuva|guarda-chuva|(?:como|qual)\b.{0,12} o tempo|previsao do tempo|quantos graus|qual (?:e )?a temperatura|(?:esta|vai estar|faz|vai fazer) (?:muito )?(?:frio|calor)|tempo de viagem|quanto tempo (?:demor|lev|ate|para chegar)|transito|como (?:chego|vou|se vai)|a que distancia|farmacia|restaurante|supermercado|posto de|bomba de gasolina|hospital|multibanco|caixa eletronico|estacionamento)/;

export function needsPlace(text: string, phone: boolean): boolean {
  const said = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return HERE.test(said) || phone && OUTSIDE.test(said);
}

/** Uma posição de há pouco serve. */
const FRESH_MS = 2 * 60_000;
const LOOK_MS = 6_000;
/** Da primeira vez, o iPhone pergunta à pessoa se deixa. */
const ASK_MS = 20_000;

/** O que se diz ao ASTRO sobre onde a pessoa está. Num computador é sempre em casa, como ela pediu. */
export async function place(): Promise<object> {
  if (!isPhone()) return { at: "home" };
  if (!("geolocation" in navigator)) return { problem: "unavailable" };
  return await new Promise((ok) => {
    const late = setTimeout(() => ok({ problem: "unavailable" }), ASK_MS);
    const done = (answer: object) => { clearTimeout(late); ok(answer); };
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => done({ latitude, longitude, accuracy }),
      ({ code, PERMISSION_DENIED }) => done({ problem: code === PERMISSION_DENIED ? "denied" : "unavailable" }),
      { maximumAge: FRESH_MS, timeout: LOOK_MS },
    );
  });
}
