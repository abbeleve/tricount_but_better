/** Extra space outside the clipped budget card for the lid and airborne coins. */
export type Flight = "burst" | "income" | "expense";
export const flightDuration = { burst: 1850, income: 1060, expense: 840 };

export function flyCoins(host: HTMLElement, kind: Flight, count: number) {
  const box = host.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "fixed", inset: "0", overflow: "hidden", pointerEvents: "none", zIndex: "90" });
  const x = box.left + box.width / 2;
  const y = box.top + box.height * .16;
  const size = box.width * .116;
  const travel = flightDuration[kind];
  const burst = kind === "burst";

  if (burst) {
    const cap = document.createElement("div");
    const width = box.width * .543;
    Object.assign(cap.style, { position: "absolute", left: `${x - width / 2}px`, top: `${y - width * .105}px`,
      width: `${width}px`, height: `${width * .22}px`, borderRadius: "50% / 35%",
      background: "repeating-linear-gradient(90deg,#293747,#eff9ff 1px,#435767 3px)",
      boxShadow: "0 2px 0 #53697c,0 6px 12px #11182744" });
    const face = document.createElement("div");
    Object.assign(face.style, { height: "64%", borderRadius: "50%", border: "2px solid #abbdd3",
      background: "radial-gradient(ellipse at center,#1d2737 0 7%,#607383 9% 58%,#cbd5e1 60%,#293848 66%)" });
    cap.append(face);
    layer.append(cap);
    const dx = (x > innerWidth * .5 ? -1 : 1) * Math.min(innerWidth * .3, 215);
    const dy = -Math.min(170, Math.max(35, y - 45));
    cap.animate([
      { transform: "none" },
      { transform: `translate(${dx}px,${dy}px) rotate(155deg)`, offset: .24 },
      { transform: `translate(${dx}px,${box.height * .33}px) rotate(280deg)`, offset: .58 },
      { transform: `translate(${dx * .5}px,${dy}px) rotate(330deg)`, offset: .81 },
      { transform: "rotate(360deg)" },
    ], { duration: travel, easing: "ease-in-out", fill: "both" });
  }

  const number = burst ? Math.min(count, 36) : Math.min(9, Math.max(4, count));
  for (let i = 0; i < number; i++) {
    const coin = document.createElement("div");
    const side = i % 2 ? 1 : -1;
    const spread = Math.random();
    const u = (Math.random() - .5) * size;
    Object.assign(coin.style, { position: "absolute", top: `${y - size / 2}px`, left: `${x - size / 2}px`,
      width: `${size}px`, height: `${size}px`, borderRadius: "50%", textAlign: "center",
      background: "linear-gradient(135deg,#d18008,#ffdd62 35%,#fff5b4 44%,#f4af14 70%,#de7f00)",
      boxShadow: "inset 0 0 0 2px #ffee9c,inset 0 0 0 3px #d48e0e,0 3px #b46804,0 5px 6px #64390025",
      color: "#b67214", textShadow: "0 1px #fff3ae", font: `bold ${size * .66}px/${size}px Georgia` });
    coin.textContent = "1";
    layer.append(coin);
    const frames: Keyframe[] = [];
    // Sample a ballistic arc out across the viewport, then gather back at the mouth.
    const distance = Math.min(450, side > 0 ? innerWidth - x - size : x - size) * (.28 + .72 * spread);
    const fall = Math.min(innerHeight - y - size, box.height * (1.1 + Math.random()));
    const height = Math.min(y - size, 90 + Math.random() * 230);
    for (let j = 0; j <= 32; j++) {
      const t = j / 32;
      let left = u, top = 0, scale = 1;
      if (burst) {
        const f = t < .58 ? t / .58 : (1 - t) / .42;
        left += side * distance * f;
        top = fall * f * f - 4 * height * f * (1 - f);
        scale = Math.min(1, f * 7);
      } else if (kind === "income") {
        left = u * (1 - t);
        top = -Math.min(390, Math.max(y, 90)) * (1 - t * t);
        scale = Math.min(1, (1 - t) * 7);
      } else {
        left = u * 3 + side * size * t;
        top = box.height * (.32 - .19 * t);
        scale = 1 - t * t;
      }
      const spin = side * (burst ? 1050 : 360) * t;
      frames.push({ transform: `translate(${left}px,${top}px) rotate(${spin / 3}deg) rotateY(${spin}deg) scale(${scale})`,
        opacity: Math.min(1, t * 9, (1 - t) * 8) });
    }
    const delay = travel * ((burst ? .08 : 0) + .28 * i / number);
    coin.animate(frames, { duration: travel * (burst ? .52 : .66), delay, fill: "both" });
  }
  document.body.append(layer);
  return () => layer.remove();
}
