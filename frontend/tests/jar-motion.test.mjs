import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/jar-motion.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { pile, shuffleCoins, CAPACITY, COIN_RADIUS, COIN_HEIGHT } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

function halfHeight({ rx, ry, rz }) {
  const y = Math.cos(rx) * Math.cos(rz) + Math.sin(rx) * Math.sin(ry) * Math.sin(rz);
  return COIN_RADIUS * Math.sqrt(1 - y * y) + COIN_HEIGHT / 2 * Math.abs(y);
}

function checkInside(coins) {
  for (const coin of coins) {
    assert.ok(Object.values(coin).every(Number.isFinite));
    assert.ok(Math.hypot(coin.x, coin.z) + Math.hypot(COIN_RADIUS, COIN_HEIGHT / 2) <= .940001);
    assert.ok(coin.y - halfHeight(coin) >= .119999);
    assert.ok(coin.y + halfHeight(coin) <= 1.690001);
  }
}

test("A pile is stable, touches the floor and grows without disturbing earlier coins", () => {
  assert.deepEqual(pile(0, 0), []);
  const coins = pile(CAPACITY, 42);
  assert.equal(coins.length, CAPACITY);
  assert.deepEqual(pile(10, 42), coins.slice(0, 10));
  assert.ok(Math.abs(coins[0].y - halfHeight(coins[0]) - .12) < 1e-6);
  assert.ok(Math.max(...coins.map(c => c.y + halfHeight(c))) > 1.3);
  assert.notDeepEqual(pile(10, 43), coins.slice(0, 10));
});

test("Tosses keep tilted coins inside the jar and preserve the count across repeated taps", () => {
  for (const count of [0, 1, 60, CAPACITY]) {
    const start = pile(count, 7), end = pile(count, 9);
    checkInside(start);
    assert.deepEqual(shuffleCoins(start, end, 0), start);
    for (let frame = 1; frame <= 50; frame++) {
      const current = shuffleCoins(start, end, frame / 50);
      assert.equal(current.length, count);
      checkInside(current);
    }
    const mid = shuffleCoins(start, end, .4);
    if (count) assert.ok(mid.some((coin, i) => coin.y > start[i].y && coin.rx !== start[i].rx));
    assert.deepEqual(shuffleCoins(mid, end, 0), mid);
    checkInside(shuffleCoins(mid, end, .5));
    assert.deepEqual(shuffleCoins(mid, end, 1), end);
  }
});
