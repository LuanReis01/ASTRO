// Faz de Cloudflare e de Anthropic, para experimentar as contas sem contas. Uso: node ia-falsa.mjs PORTA TOKEN
import { createServer } from "node:http";

const [port, token] = process.argv.slice(2);
const sse = (events) => events.map(([name, data]) => `${name ? `event: ${name}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`).join("");

createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d)).on("end", () => {
    const path = req.url.split("?")[0];
    const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (path.endsWith("/ai/v1/chat/completions")) {
      if (req.headers.authorization !== `Bearer ${token}`) return reply(401, { success: false, errors: [{ code: 10000, message: "Authentication error" }] });
      const chunk = (choice) => ["", { id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: null, ...choice }] }];
      res.writeHead(200, { "content-type": "text/event-stream" });
      return res.end(sse([chunk({ delta: { role: "assistant", content: "Resposta da Cloudflare" } }), chunk({ finish_reason: "stop" }), ["", "[DONE]"]]));
    }
    if (path !== "/v1/messages") return reply(404, {});
    const { model } = JSON.parse(raw);
    const events = [
      { type: "message_start", message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `Resposta do ${model}` } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: "message_stop" },
    ];
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(sse(events.map((e) => [e.type, e])));
  });
}).listen(Number(port), "127.0.0.1");
