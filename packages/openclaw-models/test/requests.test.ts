import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CASES, type Case } from "../../../tests/pedidos/casos.ts";
import { clockReply } from "../../openclaw-agenda/src/clock.ts";
import { orderIn } from "../../openclaw-home/src/shortcut.ts";
import { asksReport } from "../../openclaw-watch/src/health.ts";
import { GROUPS, wanted } from "../src/tools.ts";

const INSTANT: Record<string, (said: string) => boolean> = {
  relogio: (said) => clockReply(said, "Europe/Lisbon") !== undefined,
  estado: asksReport,
  luz: (said) => orderIn(said) !== undefined,
};
/** Ainda dependem de o modelo abrir o conjunto sozinho. Quando uma passar, sai daqui. */
const PENDING = new Set([
  "Quero que me mantenhas informado sobre inteligência artificial.", "me mantém informado sobre inteligência artificial",
  "quero saber tudo o que sair sobre inteligência artificial", "Isso.", "que oras são", "vai xover amanhã em coimbra",
  "tem imeio importante", "tenho imeils importantes", "que que falta eu fazer",
]);
const toolOf = (wish: string) => wish.split(":")[0]!;

/** Chega à ferramenta sem o modelo ter de abrir um conjunto, ou responde sem modelo. */
function reaches({ espera, antes = [] }: Case, said: string): boolean {
  const open = wanted([...antes.filter((_, i) => i % 2 === 0), said]);
  return espera.some((wish) => {
    if (wish in INSTANT) return INSTANT[wish]!(said);
    if (wish === "conversa") return true;
    const homes = GROUPS.filter((group) => group.tools.includes(toolOf(wish)));
    return homes.length === 0 || homes.some((group) => open.has(group.name));
  });
}

describe("pedidos como a pessoa os diz", () => {
  test("os casos estão bem escritos", () => {
    assert.equal(new Set(CASES.map(({ id }) => id)).size, CASES.length);
    const covered = new Set(CASES.flatMap(({ espera }) => espera.map(toolOf)));
    // A análise de um documento anexado não se prova assim.
    const missing = GROUPS.flatMap(({ tools }) => tools).filter((name) => !covered.has(name) && name !== "astro_agent_document");
    assert.deepEqual(missing, []);
  });
  for (const one of CASES) {
    for (const said of [one.diz, ...one.variantes ?? []]) {
      test(`${one.id}: ${said}`, { todo: PENDING.has(said) && "as palavras ainda não abrem o conjunto" }, () => assert.ok(reaches(one, said), `nenhuma destas está à vista: ${one.espera.join(", ")}`));
    }
  }
});
