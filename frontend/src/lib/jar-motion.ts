/** Jar-local units. Coins start flat, with the cylinder axis along +Y. */
export const CAPACITY = 100;
export const COIN_RADIUS = .195;
export const COIN_HEIGHT = .055;
export const DURATION_MS = 850;

export interface Coin {
  x: number; y: number; z: number;
  rx: number; ry: number; rz: number;
}

const FLOOR = .12, LID = 1.69, WALL = .94;
const HALF = COIN_HEIGHT / 2;
const TRAVEL = WALL - Math.hypot(COIN_RADIUS, HALF);
const GRID = 64, STEP = 2 * WALL / GRID;

// Rotate the face normal by X, then Y, then Z, just like the mesh.
function normal({ rx, ry, rz }: Coin) {
  const a = Math.sin(rx) * Math.sin(ry), b = Math.cos(rx);
  return {
    x: a * Math.cos(rz) - b * Math.sin(rz),
    y: a * Math.sin(rz) + b * Math.cos(rz),
    z: Math.sin(rx) * Math.cos(ry),
  };
}

function halfHeight(ny: number) {
  return COIN_RADIUS * Math.sqrt(Math.max(0, 1 - ny * ny)) + HALF * Math.abs(ny);
}

/**
 * Drop a tilted cylinder onto a sampled surface. Each vertical ray through
 * the disk is clipped by both flat faces and the round rim. Only the chosen
 * candidate writes its top surface, and only when building a resting pile.
 */
function drop(coin: Coin, heights: Float32Array, place = false) {
  const n = normal(coin);
  const h = Math.max(1e-6, Math.hypot(n.x, n.z));
  const nx = n.x / h, nz = n.z / h;
  const startX = Math.floor((coin.x + WALL - COIN_RADIUS) / STEP);
  const startZ = Math.floor((coin.z + WALL - COIN_RADIUS) / STEP);
  const span = Math.ceil(2 * COIN_RADIUS / STEP) + 1;
  let y = FLOOR + halfHeight(n.y);
  for (let i = startX; i < Math.min(GRID, startX + span); i++) {
    const dx = (i + .5) * STEP - WALL - coin.x;
    for (let j = startZ; j < Math.min(GRID, startZ + span); j++) {
      const dz = (j + .5) * STEP - WALL - coin.z;
      const u = dx * nx + dz * nz, v = dx * nz - dz * nx;
      if (Math.abs(v) > COIN_RADIUS) continue;
      const r = Math.sqrt(COIN_RADIUS ** 2 - v * v);
      const low = Math.max((-HALF - u * h) / n.y, (u * n.y - r) / h);
      const high = Math.min((HALF - u * h) / n.y, (u * n.y + r) / h);
      if (low > high) continue;
      if (place) heights[i * GRID + j] = coin.y + high;
      else y = Math.max(y, heights[i * GRID + j] - low);
    }
  }
  return y;
}

/** Reproducible at rest. The golden angle keeps each coin in the same broad
 * sector across shuffles so it won't have to fly through the entire pile. */
export function pile(count: number, seed: number): Coin[] {
  let state = Math.floor(seed * 1_000_003) | 0;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const heights = new Float32Array(GRID * GRID).fill(FLOOR);
  const coins: Coin[] = [];
  for (let i = 0; i < Math.min(count, CAPACITY); i++) {
    const lean = i < 4 ? .09 + .1 * random() : .19 + .83 * random();
    let best: Coin | undefined;
    let score = Infinity;
    for (let j = 0; j < 16; j++) {
      // Only a nearly full jar needs a second pass for flatter gaps under the lid.
      if (j === 8 && best) break;
      const tilt = j < 8 ? lean : .1;
      const polar = j < 8 ? i * 2.399963 + 2 * random() - 1 : 2 * Math.PI * random();
      const angle = 2 * Math.PI * random();
      const distance = TRAVEL * Math.sqrt(random());
      const coin = {
        x: Math.sin(polar) * distance, y: 0, z: Math.cos(polar) * distance,
        rx: tilt * Math.cos(angle), ry: (random() - .5) * .8, rz: tilt * Math.sin(angle),
      };
      coin.y = drop(coin, heights);
      if (j < 8 && coin.y + halfHeight(normal(coin).y) > LID) continue;
      const cost = coin.y - .11 * distance;
      if (cost < score) { best = coin; score = cost; }
    }
    if (!best) break;
    best.y = Math.min(best.y, LID - halfHeight(normal(best).y));
    drop(best, heights, true);
    coins.push(best);
  }
  return coins;
}

/** Sample a toss and a smaller rebound directly in time, so dropped frames
 * don't affect the result. A new tap can use the current frame as its start. */
export function shuffleCoins(from: Coin[], to: Coin[], t: number): Coin[] {
  if (t <= 0) return from;
  if (t >= 1) return to;
  return to.map((b, i) => {
    const a = from[i];
    const energy = (i * .618 + Math.abs(b.x)) % 1;
    const elapsed = t - .13 - .12 * Math.abs(a.z);
    if (elapsed <= 0) return a;
    const flight = .43 + .15 * energy;
    const rebound = (elapsed - flight) / .18;
    if (rebound >= 1) return b;
    const u = Math.min(1, elapsed / flight);
    const progress = u * u * (3 - 2 * u);
    const mix = (start: number, end: number) => start + (end - start) * progress;
    const arc = rebound > 0 ? .55 * rebound * (1 - rebound) : 4 * u * (1 - u);
    const turn = arc * (i % 2 ? -1 : 1);
    const x = mix(a.x, b.x), z = mix(a.z, b.z);
    const s = Math.sin(turn * .21), c = Math.cos(turn * .21);
    const coin = {
      x: c * x + s * z, y: mix(a.y, b.y), z: c * z - s * x,
      rx: mix(a.rx, b.rx) + .63 * turn,
      ry: mix(a.ry, b.ry) + (1 + energy) * turn,
      rz: mix(a.rz, b.rz) + .46 * turn,
    };
    const half = halfHeight(normal(coin).y);
    const lift = (.14 + .14 * energy + .09 * b.y) * arc;
    const excess = Math.max(0, coin.y + lift + half - LID);
    coin.y = Math.max(FLOOR + half, coin.y + lift - 1.35 * excess);
    return coin;
  });
}
