import { fallbackJar } from "./jar-fallback";
import { DURATION_MS, pile, shuffleCoins } from "./jar-motion";
import { createJar } from "./jar-renderer";

function arc(t: number) {
  return t > 0 && t < 1 ? 4 * t * (1 - t) : 0;
}

/** One still frame at rest. Only the button starts a render loop. */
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
  let canvas = makeCanvas();
  let renderer = createJar(canvas, label, amount, negative);

  function draw(moving = false) {
    renderer?.draw(coins, lift, tilt, moving);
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

  return {
    shake(reducedMotion: boolean) {
      cancelAnimationFrame(frame);
      const from = coins, to = pile(count, ++seed);
      const startLift = lift, startTilt = tilt;
      const start = performance.now();

      function animate(now: number) {
        const t = reducedMotion ? 1 : Math.min(1, Math.max(0, now - start) / DURATION_MS);
        // Keep the current pose on a second tap. Coins land after the glass.
        const carry = Math.max(0, 1 - t / .19) ** 2;
        lift = startLift * carry + .17 * arc(t / .42) + .027 * arc((t - .42) / .16);
        tilt = startTilt * carry + .064 * arc(t / .39) - .032 * arc((t - .39) / .23);
        coins = shuffleCoins(from, to, t);
        draw(t < 1);
        if (t < 1) frame = requestAnimationFrame(animate);
      }
      if (reducedMotion) animate(start);
      else frame = requestAnimationFrame(animate);
    },
    dispose() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", switchToCanvas2D);
      renderer?.dispose();
      canvas.remove();
    },
  };
}
