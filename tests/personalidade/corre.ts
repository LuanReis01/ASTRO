/**
 * Tem as conversas de conversas.ts com um modelo de verdade e mostra o que ele respondeu e o que falhou.
 * Precisa de um pedido do ASTRO real (o corpo do pedido ao modelo gratuito, com as instruções) e de um endereço compatível com
 * a OpenAI, como um llama.cpp nesta máquina. Não usa a conta da Cloudflare.
 * Uso: node tests/personalidade/corre.ts pedido.json http://127.0.0.1:8000/v1 [id,id]
 */
import { readFileSync } from "node:fs";
import { CONVERSAS, faltas } from "./conversas.ts";

interface Message { readonly role: string; readonly content: string }
const [file, url, only] = process.argv.slice(2);
if (!file || !url) throw new Error("Falta o pedido ou o endereço.");
const text = (content: unknown) => typeof content === "string" ? content : (content as { text: string }[]).map((part) => part.text).join("");
const system = text((JSON.parse(readFileSync(file, "utf8")) as { content: unknown }[])[0]!.content);

async function ask(messages: readonly Message[]): Promise<string> {
  const response = await fetch(`${url}/chat/completions`, {
    method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(1_800_000),
    body: JSON.stringify({ model: "gemma", messages, max_tokens: 220, temperature: 1, top_p: 0.95, top_k: 64 }),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return ((await response.json()) as { choices: [{ message: Message }] }).choices[0].message.content.trim();
}

const answers: [string, string][] = [];
for (const { id, diz, dia, serio } of CONVERSAS.filter(({ id }) => !only || only.split(",").includes(id))) {
  const messages: Message[] = [{ role: "system", content: system }];
  console.log(`\n## ${id}${serio ? " (sério)" : ""}`);
  for (const [turn, said] of diz.entries()) {
    const before = ["Agora: sexta-feira, 8 de janeiro de 2027 às 09:10 (Europe/Lisbon).", ...dia && turn === 0 ? [dia] : []].join("\n");
    messages.push({ role: "user", content: `${before}\n\n${said}` });
    const answer = await ask(messages);
    messages.push({ role: "assistant", content: answer });
    answers.push([id, answer]);
    console.log(`> ${said}\n${answer}`);
  }
}
const wrong = faltas(answers, system);
console.log(`\n${answers.length} respostas, ${wrong.length} faltas.${wrong.map((one) => `\n- ${one}`).join("")}`);
