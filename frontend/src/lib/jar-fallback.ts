import { COIN_HEIGHT, COIN_RADIUS, type Coin, type JarEffects } from "./jar-motion";

const { sin, cos } = Math;
const up = cos(.18), depth = sin(.18);
const radius = 100 * COIN_RADIUS;

/** Orthographic projection for devices without WebGL. Use the same coin poses and camera. */
export function fallbackJar(canvas: HTMLCanvasElement, label: string, amount: string, negative: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const gradient = (r: number, ...colors: string[]) => {
    const paint = ctx.createLinearGradient(-r, 0, r, 0);
    colors.forEach((color, i) => paint.addColorStop(i / (colors.length - 1), color));
    return paint;
  };
  const glass = gradient(100, "#54899f88", "#effdff51", "#c1e3ef30", "#ffffff42", "#5b889b88");
  const metal = gradient(81, "#63707a", "#fff", "#b6c4cf", "#72828b", "#52616e", "#d9e1e6", "#677982");
  const gold = gradient(radius, "#c77a13", "#fff2aa", "#ffcb41", "#eda023");
  const edge = gradient(radius, "#8c4204", "#e39917", "#b96c05", "#f7ba35", "#874506");
  const paper = gradient(90, "#ddc59c", "#fff9ec", "#fffdf4", "#fff8e7", "#dac496");
  const body = new Path2D("M-74 -82H74V-64C74 -52 100 -56 100 -24V94Q100 116 84 120Q0 135 -84 120Q-100 116 -100 94V-24C-100 -56 -74 -52 -74 -64Z");
  const sticker = new Path2D("M-88 11Q0 25 88 11V66Q0 81 -88 66Z");
  const oval = (y: number, w: number, h: number, color: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.ellipse(0, y, w, h, 0, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  };

  const drawCoin = ({ x, y, z, rx, ry, rz }: Coin) => {
    // The projected face normal determines the short axis and thickness of the disk.
    const nx = sin(ry) * sin(rx) * cos(rz) - cos(rx) * sin(rz);
    const ny = sin(ry) * sin(rx) * sin(rz) + cos(rx) * cos(rz);
    const nz = cos(ry) * sin(rx);
    const facing = depth * ny + up * nz;
    const h = Math.abs(facing) * radius;
    const thickness = COIN_HEIGHT * 100 * Math.hypot(nx, depth * nz - up * ny);
    ctx.save();
    ctx.translate(x * 100, ((1.135 - y) * up + z * depth) * 100);
    ctx.rotate(Math.atan2(nx, up * ny - depth * nz) + (facing < 0 ? Math.PI : 0));
    oval(0, radius, h + thickness / 2, edge);
    oval(-thickness / 2, radius, h, gold);
    if (h > 4) {
      oval(-thickness / 2, radius * .85, h * .85, "#b16b11");
      oval(-thickness / 2, radius * .79, h * .79, gold);
    }
    ctx.restore();
  };

  return {
    draw(coins: Coin[], lift: number, tilt: number, _moving: boolean, { open, diamond }: JarEffects) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(canvas.width / 304, canvas.height / 270);
      oval(122, 102 - lift * 60, 11, "#19304322");
      ctx.translate(0, -lift * 100);
      ctx.rotate(tilt);
      ctx.fillStyle = glass;
      ctx.fill(body);
      ctx.save();
      ctx.clip(body);
      oval(101, 96, 19, "#6696ad55");
      [...coins].sort((a, b) => up * (a.z - b.z) + depth * (a.y - b.y)).forEach(drawCoin);
      if (diamond) {
        ctx.save();
        ctx.translate(diamond.x * 100, ((1.135 - diamond.y) * up + diamond.z * depth) * 100);
        ctx.rotate(-diamond.rz);
        ctx.fillStyle = gradient(17, "#1177ee", "#b2ffff", "#2377eb");
        ctx.fill(new Path2D("M-17 0L-10 -10H10L17 0L0 15Z"));
        ctx.fillStyle = "#e3ffff";
        ctx.fill(new Path2D("M-10 -10L0 15L7 -1Z"));
        ctx.restore();
      }
      ctx.restore();
      ctx.strokeStyle = "#7094a8";
      ctx.lineWidth = 2;
      ctx.stroke(body);
      ctx.strokeStyle = "#ffffffbd";
      ctx.lineWidth = 6;
      ctx.stroke(new Path2D("M-77 -46Q-92 -40 -92 -20V79M-92 85Q-92 107 -79 110M94 -11V75"));
      ctx.fillStyle = paper;
      ctx.fill(sticker);
      ctx.textAlign = "center";
      ctx.fillStyle = "#715e42";
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillText(label, 0, 38, 156);
      ctx.fillStyle = negative ? "#a13314" : "#332817";
      ctx.font = "700 21px system-ui, sans-serif";
      ctx.fillText(amount, 0, 62, 156);
      if (open) { ctx.restore(); return; }
      ctx.fillStyle = metal;
      ctx.fillRect(-81, -94, 162, 21);
      oval(-73, 81, 14, metal);
      ctx.fillStyle = "#27334248";
      for (let x = -79; x <= 79; x += 4) ctx.fillRect(x, -91 + 14 * Math.sqrt(1 - (x / 81) ** 2), 1.5, 15);
      oval(-94, 81, 14, "#dce4e9");
      oval(-94, 75, 12, "#abb8c0");
      oval(-95, 74, 11, "#cbd5db");
      ctx.restore();
    },
    dispose() { /* No GPU resources. */ },
  };
}
