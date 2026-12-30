import assert from "node:assert/strict";
import { test } from "node:test";
import { debate } from "../src/debate.ts";
import type { Order } from "../src/runs.ts";

test("o crítico e o defensor não se veem, e o juiz lê os dois", async () => {
  const orders: Order[] = [];
  const work = async (order: Order) => {
    orders.push(order);
    return { report: order.brief.includes("Você é o crítico") ? "É caro" : order.brief.includes("Você é o defensor") ? "Poupa tempo" : "Não venda", run: {} as never, spent: 0 };
  };
  assert.deepEqual(await debate({ work }, "Vender o carro", "Agora", undefined), { against: "É caro", in_favour: "Poupa tempo", judge: "Não venda" });
  assert.deepEqual(orders.map(({ agent, offline }) => [agent, offline]), Array(3).fill(["auditor", true]));
  for (const { task } of orders.slice(0, 2)) assert.equal(task, "Decisão: Vender o carro");
  assert.match(orders[2]!.task, /É caro.*Poupa tempo/s);
});
