import pg from "pg";
import { createLocalEmbedder, downloadModel, Memory, migrate } from "./index.ts";

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Falta a variável ${name}.`);
  return value;
};

async function withPool(work: (pool: pg.Pool) => Promise<string>): Promise<string> {
  const pool = new pg.Pool({ connectionString: env("ASTRO_DATABASE_URL") });
  try {
    return await work(pool);
  } finally {
    await pool.end();
  }
}

const COMMANDS: Readonly<Record<string, () => Promise<string>>> = {
  "download-model": async () => {
    await downloadModel(env("ASTRO_MODEL_DIR"));
    return "Modelo pronto.";
  },
  migrate: () => withPool(async (pool) => {
    const applied = await migrate(pool);
    return applied.length > 0 ? `Migrações aplicadas: ${applied.join(", ")}` : "A base já estava atualizada.";
  }),
  index: () => withPool(async (pool) => {
    const embedder = await createLocalEmbedder(env("ASTRO_MODEL_DIR"));
    return `Factos indexados: ${await new Memory({ pool, embedder }).indexPending()}`;
  }),
};

const name = process.argv[2] ?? "";
const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
if (!command) {
  console.error(`Uso: pnpm memory <${Object.keys(COMMANDS).join("|")}>`);
  process.exit(2);
}
try {
  console.log(await command());
} catch (error) {
  // O fetch só diz "fetch failed"; o motivo vem na causa.
  const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
  console.error(error instanceof Error ? error.message + cause : error);
  process.exitCode = 1;
}
