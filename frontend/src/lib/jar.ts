import { fallbackJar } from "./jar-fallback";
import { flightDuration, flyCoins, type Flight } from "./jar-flight";
import { DURATION_MS, jewel, pile, rapidTap, rollCoins, shuffleCoins } from "./jar-motion";
import { createJar } from "./jar-renderer";

function arc(t: number) {
  return t > 0 && t < 1 ? 4 * t * (1 - t) : 0;
}

/** A single animation loop handles touch, gravity and budget changes, then sleeps. */
export function mountJar(host: HTMLElement, count: number, label: string, amount: string, negative: boolean) {
  const makeCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 640;
    canvas.style.width = "100%";
    canvas.style.display = "block";
    return canvas;
  };
  let seed = 1;
  let coins = pile(count, seed);
  let frame = 0, lift = 0, tilt = 0;
  let slope = 0, target = 0;
  let open = false, rare = false;
  let stopFlight: (() => void) | undefined;
  let animate: ((now: number) => boolean) | undefined;
  const taps: number[] = [];
  let canvas = makeCanvas();
  let renderer = createJar(canvas, label, amount, negative);

  function draw(moving = false) {
    const rolled = rollCoins(coins, slope);
    renderer?.draw(rolled, lift, tilt, moving, { open, diamond: rare ? jewel(rolled) : null });
    host.style.setProperty("--lift", String(lift));
  }

  function switchToCanvas2D() {
    canvas.removeEventListener("webglcontextlost", switchToCanvas2D);
    renderer?.dispose();
    // A canvas with a WebGL context cannot be switched to 2D.
    canvas = makeCanvas();
    renderer = fallbackJar(canvas, label, amount, negative);
    if (renderer) host.replaceChildren(canvas);
    else host.replaceChildren();
    draw();
  }

  if (renderer) {
    canvas.addEventListener("webglcontextlost", switchToCanvas2D);
    host.replaceChildren(canvas);
    draw();
  } else {
    switchToCanvas2D();
  }

  function tick(now: number) {
    frame = 0;
    slope += (target - slope) * .23;
    if (Math.abs(target - slope) < .008) slope = target;
    if (animate && !animate(now)) animate = undefined;
    const moving = !!animate || slope !== target;
    draw(moving);
    if (moving) frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function flight(kind: Flight, previous: number) {
    if (typeof Element.prototype.animate !== "function") return;
    stopFlight?.();
    const start = performance.now();
    const burst = kind === "burst";
    const incoming = kind === "income";
    const total = burst ? count : Math.max(count, previous);
    const rest = burst ? 0 : Math.max(0, Math.min(count, previous, total - 4));
    const full = pile(total, ++seed);
    open = burst;
    tilt = lift = 0;
    stopFlight = flyCoins(host, kind, burst ? count : total - rest);
    animate = (now) => {
      const t = Math.max(0, Math.min(1, (now - start) / flightDuration[kind]));
      let n: number;
      if (burst) {
        const out = Math.min(1, Math.max(0, (t - .07) / .31));
        const back = Math.min(1, Math.max(0, (t - .56) / .33));
        n = Math.round(count * (1 - out + back));
      } else {
        const f = Math.max(0, Math.min(1, (t - (incoming ? .46 : .06)) / .47));
        n = incoming ? rest + Math.round((count - rest) * f) : total - Math.round((total - rest) * f);
      }
      coins = full.slice(0, n);
      if (t >= 1) {
        open = false;
        coins = full.slice(0, count);
        stopFlight?.();
        stopFlight = undefined;
      }
      return t < 1;
    };
    wake();
  }

  return {
    lean(value: number) {
      if (!Number.isFinite(value) || !count || (Math.abs(target - value) < .015 && value !== 0)) return;
      if (target === value) return;
      target = value;
      wake();
    },
    balanceChange(previous: number, incoming: boolean) {
      flight(incoming ? "income" : "expense", previous);
    },
    shake(reducedMotion: boolean, source: "tap" | "phone" = "tap") {
      if (stopFlight || (source === "phone" && (!count || reducedMotion))) return;
      rare = count > 0 && Math.random() < .025;
      if (source === "tap" && rapidTap(taps, performance.now()) && !reducedMotion) {
        flight("burst", count);
        return "burst";
      }
      const from = coins, to = pile(count, ++seed);
      const startLift = lift, startTilt = tilt;
      const start = performance.now();

      animate = (now) => {
        const t = reducedMotion ? 1 : Math.min(1, Math.max(0, now - start) / DURATION_MS);
        // Keep the current pose on a second tap. Coins land after the glass.
        const carry = Math.max(0, 1 - t / .19) ** 2;
        lift = startLift * carry + .17 * arc(t / .42) + .027 * arc((t - .42) / .16);
        tilt = startTilt * carry + .064 * arc(t / .39) - .032 * arc((t - .39) / .23);
        coins = shuffleCoins(from, to, t);
        return t < 1;
      };
      if (reducedMotion) {
        cancelAnimationFrame(frame);
        slope = target = 0;
        tick(start);
      } else {
        wake();
      }
      return rare ? "diamond" : "shake";
    },
    dispose() {
      cancelAnimationFrame(frame);
      stopFlight?.();
      canvas.removeEventListener("webglcontextlost", switchToCanvas2D);
      renderer?.dispose();
      canvas.remove();
    },
  };
}
