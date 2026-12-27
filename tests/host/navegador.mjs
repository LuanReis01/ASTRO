// Pede um código de ligação ao Gateway, como a página do ASTRO faz num navegador novo.
// Escreve o código e, depois de aprovado, os acessos recebidos.
import { createHash, generateKeyPairSync, sign } from "node:crypto";

const keys = generateKeyPairSync("ed25519");
const raw = Buffer.from(keys.publicKey.export({ format: "jwk" }).x, "base64url");
const deviceId = createHash("sha256").update(raw).digest("hex");

async function ask(action, requestId) {
  const signature = sign(null, Buffer.from(["openclaw-browser-pair-v1", action, deviceId, requestId ?? ""].join("\n")), keys.privateKey);
  const response = await fetch(`http://127.0.0.1:18789/__openclaw__/browser-pair/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:18789" },
    body: JSON.stringify({ deviceId, publicKey: raw.toString("base64url"), signature: signature.toString("base64url"), requestId }),
  });
  return response.json();
}

const { requestId, command } = await ask("start");
console.log(command.match(/[A-Z0-9]{4}-[A-Z0-9]{4}/)[0]);
for (let i = 0; i < 30; i++) {
  await new Promise((ok) => setTimeout(ok, 2000));
  const answer = await ask("collect", requestId);
  if (answer.status !== "approved") continue;
  console.log(answer.scopes.join(" "));
  process.exit(answer.deviceToken ? 0 : 1);
}
process.exit(1);
