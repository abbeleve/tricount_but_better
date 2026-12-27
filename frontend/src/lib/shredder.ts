import { prefersReducedMotion } from "./entrance";

/** A transient receipt survives navigation back to the list, without delaying it. */
export function shredReceipt(title: string, total: string) {
  if (prefersReducedMotion()) return;
  const canvas = document.createElement("canvas");
  const paper = document.createElement("canvas");
  canvas.width = 520;
  canvas.height = 600;
  paper.width = 288;
  paper.height = 220;
  const ctx = canvas.getContext("2d");
  const print = paper.getContext("2d");
  if (!ctx || !print) return;

  print.scale(2, 2);
  print.fillStyle = "#fffdf3";
  print.fillRect(0, 0, 144, 110);
  print.strokeStyle = "#c5bdaf";
  print.strokeRect(.5, .5, 143, 109);
  print.fillStyle = "#283137";
  print.textAlign = "center";
  print.font = "600 12px system-ui";
  print.fillText(title.length > 21 ? title.slice(0, 20) + "…" : title, 72, 23, 120);
  print.font = "bold 17px monospace";
  print.fillText(total, 72, 68, 122);
  for (let x = 14; x < 128; x += 2) {
    print.fillRect(x, 80, x % 7 < 2 ? 2 : 1, 16);
    if (x % 4 === 2) print.fillRect(x, 36, 2, 1);
  }

  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed", zIndex: "110", pointerEvents: "none", width: "min(260px, 94vw)",
    top: "48%", left: "50%", transform: "translate(-50%, -50%)",
    filter: "drop-shadow(0 10px 12px #10192330)",
  });
  document.body.append(canvas);
  ctx.scale(2, 2);
  const housing = ctx.createLinearGradient(0, 115, 0, 153);
  ["#637387", "#334155", "#17202f"].forEach((color, i) => housing.addColorStop(i / 2, color));
  const start = performance.now();

  const frame = (now: number) => {
    const ms = now - start;
    if (ms > 1320 || !canvas.isConnected) { canvas.remove(); return; }
    const progress = Math.max(0, Math.min(1, (ms - 180) / 610));
    const drop = Math.max(0, (ms - 790) / 530);
    canvas.style.opacity = String(Math.max(0, Math.min(ms / 100, 1, (1320 - ms) / 240)));
    ctx.clearRect(0, 0, 260, 300);
    ctx.save();
    ctx.translate(130, 134);
    ctx.rotate(Math.sin(ms / 15) * .013 * Math.sin(progress * Math.PI));
    ctx.translate(-130, -134);
    const feed = progress * 110;
    if (feed < 110) ctx.drawImage(paper, 0, 0, 288, 220 - feed * 2, 58, 14 + feed, 144, 110 - feed);
    for (let i = 0; i < 12 && feed > 0; i++) {
      const sway = Math.sin(i * 5 + .4);
      ctx.save();
      ctx.translate(58 + i * 12 + drop * sway * 37, 145 + drop ** 2 * (92 + i % 4 * 19));
      ctx.rotate(sway * (.04 * progress + .45 * drop));
      ctx.drawImage(paper, i * 24, 220 - feed * 2, 22, feed * 2, 0, 0, 11, feed);
      ctx.restore();
    }
    ctx.fillStyle = housing;
    ctx.beginPath();
    ctx.roundRect(35, 115, 190, 38, 11);
    ctx.fill();
    ctx.fillStyle = "#111723";
    ctx.fillRect(50, 121, 160, 4);
    ctx.fillStyle = "#57ecb5";
    ctx.fillRect(194, 136, 13, 4);
    ctx.restore();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
