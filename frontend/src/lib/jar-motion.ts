/** Jar-local units. Coins start flat, with the cylinder axis along +Y. */
export const CAPACITY = 100;
export const COIN_RADIUS = .195;
export const COIN_HEIGHT = .055;
export const DURATION_MS = 850;

export interface Coin {
  x: number; y: number; z: number;
  rx: number; ry: number; rz: number;
}

export interface JarEffects {
  open: boolean;
  diamond: Coin | null;
}

/** Project gravity onto the screen's horizontal axis, including landscape. */
export function gravity(beta: number, gamma: number, angle: number) {
  const deg = Math.PI / 180;
  const x = Math.sin(gamma * deg) * Math.cos(beta * deg);
  const y = Math.sin(beta * deg);
  const g = x * Math.cos(angle * deg) + y * Math.sin(angle * deg);
  return Math.sign(g) * Math.min(1, Math.max(0, Math.abs(g) - .035) * 2.4);
}

export function rapidTap(taps: number[], now: number) {
  while (taps.length && taps[0] < now - 3000) taps.shift();
  taps.push(now);
  if (taps.length < 10) return false;
  taps.length = 0;
  return true;
}

type Reading = DeviceMotionEvent["acceleration"];
type Vector = { x: number; y: number; z: number };

function usable(v: Reading): v is Vector {
  return !!v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

/** Two strong, opposing impulses distinguish a deliberate shake from a tilt
 * or a single bump. Return null if the device sent no usable acceleration. */
export function shakeDetector() {
  let baseline: Vector | undefined;
  let last = -Infinity, cooldown = -Infinity;
  let peak: (Vector & { time: number; strength: number }) | undefined;
  return (event: DeviceMotionEvent, now: number): boolean | null => {
    const linear = event.acceleration;
    const raw = event.accelerationIncludingGravity;
    let v: Vector;
    if (usable(linear)) {
      v = linear;
    } else if (usable(raw)) {
      // Older phones only supply the combined reading. Follow slow changes
      // in gravity as the screen turns, leaving the short impulses intact.
      if (!baseline || now - last > 500) baseline = { x: raw.x, y: raw.y, z: raw.z };
      v = { x: raw.x - baseline.x, y: raw.y - baseline.y, z: raw.z - baseline.z };
      const alpha = Math.min(1, (now - last) / 350);
      baseline.x += v.x * alpha;
      baseline.y += v.y * alpha;
      baseline.z += v.z * alpha;
      last = now;
    } else return null;

    if (now < cooldown) return false;
    const strength = Math.hypot(v.x, v.y, v.z);
    if (strength < 11) return false; // m/s², above normal hand movements
    if (peak && now - peak.time <= 340) {
      const dot = peak.x * v.x + peak.y * v.y + peak.z * v.z;
      if (now - peak.time >= 35 && dot < -.5 * strength * peak.strength) {
        peak = undefined;
        cooldown = now + DURATION_MS + 150;
        return true;
      }
    } else peak = { x: v.x, y: v.y, z: v.z, time: now, strength };
    return false;
  };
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

/** Compress the pile towards the lower wall. Base coins roll along the floor,
 * upper layers slide further and bank up on the downhill side. */
export function rollCoins(coins: Coin[], slope: number): Coin[] {
  if (!slope) return coins;
  const packed = coins.length / CAPACITY;
  return coins.map((c) => {
    const side = Math.sqrt(Math.max(0, TRAVEL ** 2 - c.z ** 2));
    const a = Math.abs(slope) * (.73 - .55 * packed) * (.84 + .12 * c.y);
    const x = c.x + (Math.sign(slope) * side - c.x) * a;
    const turn = (c.x - x) / COIN_RADIUS;
    const moved = { ...c, x, rz: c.rz + .34 * turn, ry: c.ry + turn * .65 };
    const half = halfHeight(normal(moved).y);
    const y = c.y + slope * x * .26 * (c.y - FLOOR);
    moved.y = Math.max(FLOOR + half, Math.min(LID - half, y));
    return moved;
  });
}

/** In a shallow pile the label hides the top. Nestle the gem in a gap
 * along the front of the glass instead, without changing the amount. */
export function jewel(coins: Coin[]): Coin | null {
  if (!coins.length) return null;
  const rank = (c: Coin) => c.y + .52 * c.z;
  const c = coins.reduce((a, b) => rank(a) >= rank(b) ? a : b);
  const y = Math.min(1.56, c.y + .165);
  if (y < 1.07) {
    let best = -1, x = 0, z = 0;
    for (let i = -6; i <= 6; i++) {
      const a = i * .105;
      const dx = .77 * Math.sin(a), dz = .77 * Math.cos(a);
      const gap = Math.min(...coins.map((p) => Math.hypot(p.x - dx, p.z - dz, p.y - .24)));
      const score = Math.min(.37, gap) - Math.abs(dx - c.x) * .1;
      if (score > best) { best = score; x = dx; z = dz; }
    }
    return { x, y: .24, z, rx: .46, ry: c.ry, rz: -.13 };
  }
  const z = Math.min(Math.sqrt(.77 ** 2 - c.x ** 2), c.z + .08);
  return { ...c, y, z, rx: .36, ry: c.ry, rz: c.rz * .38 };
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
