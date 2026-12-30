import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { distance, isAway, nameOf, readSpot, Spots, tellWhere } from "../src/where.ts";
import { LISBON } from "./fake.ts";

const at = (latitude: number, longitude: number) => ({ latitude, longitude, accuracy: 20 });

describe("onde a pessoa está", () => {
  test("diz a terra, e a cidade a que está encostada, sem perguntar a ninguém", () => {
    assert.equal(nameOf(at(41.1496, -8.6109)), "Porto, Portugal");
    assert.equal(nameOf(at(41.183, -8.555)), "Rio Tinto, perto de Porto, Portugal");
    assert.equal(nameOf(at(38.7223, -9.1393)), "Lisboa, Portugal");
    assert.equal(nameOf(at(-23.55, -46.63)), "São Paulo, Brasil");
    assert.equal(nameOf(at(35, -40)), undefined, "no meio do Atlântico");
    assert.equal(Math.round(distance(at(41.1496, -8.6109), at(38.7223, -9.1393))), 274);
  });
  test("perto de casa é em casa, e longe diz onde é, sem as coordenadas", () => {
    assert.equal(isAway(at(38.75, -9.16), LISBON), false);
    assert.match(tellWhere(at(38.75, -9.16), LISBON), /em casa ou lá perto: Lisboa/);
    assert.equal(isAway(at(41.1496, -8.6109), LISBON), true);
    const away = tellWhere(at(41.1496, -8.6109), LISBON);
    assert.match(away, /agora em Porto, Portugal/);
    assert.doesNotMatch(away, /41|8\.6/);
    assert.match(tellWhere({ at: "home" }, LISBON), /em casa/);
    assert.match(tellWhere({ at: "home" }, undefined), /pergunte qual é/);
    assert.match(tellWhere({ problem: "denied" }, LISBON), /Serviços de Localização/);
    assert.equal(isAway({ problem: "denied" }, LISBON), false);
  });
  test("só aceita o que faz sentido, e esquece ao fim de dez minutos", () => {
    assert.deepEqual(readSpot({ runId: "r", at: "home" }), { at: "home" });
    for (const bad of [{}, { latitude: 91, longitude: 0, accuracy: 1 }, { latitude: "41", longitude: 0, accuracy: 1 }, { latitude: 41, longitude: 0 }, { latitude: NaN, longitude: 0, accuracy: 1 }, { problem: "outro" }]) assert.equal(readSpot(bad), undefined);
    const spots = new Spots();
    spots.put("r", { at: "home" }, 0);
    assert.deepEqual(spots.of("r", 1_000), { at: "home" });
    assert.equal(spots.of("outro", 1_000), undefined);
    assert.equal(spots.of("r", 11 * 60_000), undefined);
  });
});
