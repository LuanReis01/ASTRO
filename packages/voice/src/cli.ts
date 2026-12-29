import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { text } from "node:stream/consumers";
import { ask } from "./client.ts";
import { download, RECOGNIZER, SPEAKER, voiceId, VOICES } from "./models.ts";
import { createVoiceServer } from "./server.ts";

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Falta a variável ${name}.`);
  return value;
};
const argument = (): string => {
  const value = process.argv[3];
  if (!value) throw new Error("Falta indicar o ficheiro.");
  return value;
};
const socket = () => env("ASTRO_VOICE_SOCKET");

const COMMANDS: Readonly<Record<string, () => Promise<void>>> = {
  download: async () => {
    const id = voiceId(process.env["ASTRO_VOICE"]);
    await download(env("ASTRO_VOICE_MODEL_DIR"), [...RECOGNIZER, SPEAKER, ...VOICES[id].files]);
    console.log(`Voz pronta: ${id}.`);
  },
  serve: async () => {
    // Só aqui, para que os pedidos rápidos não carreguem o módulo nativo.
    const { createEngine } = await import("./engine.ts");
    const server = createVoiceServer(await createEngine(env("ASTRO_VOICE_MODEL_DIR"), voiceId(process.env["ASTRO_VOICE"])));
    // Na VM, o systemd cria o socket e entrega-o já aberto.
    if (process.env["LISTEN_PID"] === String(process.pid)) server.listen({ fd: 3 });
    else {
      rmSync(socket(), { force: true });
      server.listen(socket());
    }
    process.once("SIGTERM", () => server.close());
    server.on("listening", () => console.log("Voz pronta."));
  },
  status: async () => console.log((await ask(socket(), "/estado")).toString("utf8")),
  transcribe: async () => {
    process.stdout.write(await ask(socket(), "/transcrever", readFileSync(argument())));
  },
  speak: async () => {
    const target = argument();
    const format = extname(target).slice(1).replace("opus", "ogg") || "mp3";
    writeFileSync(target, await ask(socket(), `/falar?formato=${format}`, Buffer.from(await text(process.stdin))));
  },
};

const name = process.argv[2] ?? "";
const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
if (!command) {
  console.error(`Uso: pnpm voice <${Object.keys(COMMANDS).join("|")}>`);
  process.exit(2);
}
try {
  await command();
} catch (error) {
  const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
  console.error(error instanceof Error ? error.message + cause : error);
  process.exitCode = 1;
}
