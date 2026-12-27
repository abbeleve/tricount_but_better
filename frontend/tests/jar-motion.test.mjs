import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/jar-motion.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { pile, shuffleCoins, rollCoins, rapidTap, shakeDetector, gravity, jewel, CAPACITY, COIN_RADIUS, COIN_HEIGHT } =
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

test("Tilt moves coins downhill without changing the resting pile in portrait or landscape", () => {
  const start = pile(CAPACITY, 3);
  assert.equal(gravity(0, 1, 0), 0);
  assert.equal(gravity(0, 30, 0), 1);
  assert.equal(gravity(30, 0, 270), -1);
  assert.equal(rollCoins(start, 0), start);
  for (const tilt of [-1, -.4, .4, 1]) {
    const tilted = rollCoins(start, tilt);
    checkInside(tilted);
    assert.ok(tilted.every((c, i) => (c.x - start[i].x) * tilt >= 0));
    assert.deepEqual(start, pile(CAPACITY, 3));
  }
  assert.equal(jewel([]), null);
  assert.ok(jewel(start).y <= 1.59);
  for (const n of [1, 15, 30, 50, 80]) {
    const stone = jewel(start.slice(0, n));
    assert.ok(stone.y < .3 || stone.y > 1, "The label must not hide a discovered diamond");
    assert.ok(Math.hypot(stone.x, stone.z) <= .771);
  }
});

test("A storm needs ten taps in a rolling three-second window and resets after firing", () => {
  const taps = [];
  for (let i = 0; i < 9; i++) assert.equal(rapidTap(taps, i * 100), false);
  assert.equal(rapidTap(taps, 3001), false);
  assert.equal(rapidTap(taps, 3010), true);
  assert.equal(rapidTap(taps, 3100), false);
});

test("A shake needs strong opposed impulses close in time, then waits for the coins to settle", () => {
  const detect = shakeDetector();
  const sample = (ms, x, y = 0, z = 0) => detect({ acceleration: { x, y, z } }, ms);
  assert.equal(detect({ acceleration: null }, 0), null);
  assert.equal(sample(10, NaN), null);
  assert.equal(sample(20, 6), false);
  assert.equal(sample(80, -6), false);
  assert.equal(sample(110, 17), false);
  assert.equal(sample(200, 21), false);
  assert.equal(sample(280, 0, 17), false);
  assert.equal(sample(520, -16), false, "original bump has expired");
  assert.equal(sample(525, 16), false, "not two readings from one spike");
  assert.equal(sample(620, 16), true);
  assert.equal(sample(710, -16), false);
  assert.equal(sample(800, 16), false);
  assert.equal(sample(1700, 0, 9, -15), false);
  assert.equal(sample(1800, 0, -8, 17), true);
});

test("Gravity-only sensors ignore a slow screen rotation and respond to a shake", () => {
  const detect = shakeDetector();
  const sample = (ms, x, y, z) => detect({ accelerationIncludingGravity: { x, y, z } }, ms);
  for (let i = 0; i <= 50; i++) {
    const angle = i * Math.PI / 100;
    assert.equal(sample(20 * i, 9.81 * Math.cos(angle), 9.81 * Math.sin(angle), 0), false);
  }
  assert.equal(sample(2000, 0, 9.81, 0), false);
  assert.equal(sample(2020, 0, 9.81, -15), false);
  assert.equal(sample(2110, 0, 9.81, 14), true);
});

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
