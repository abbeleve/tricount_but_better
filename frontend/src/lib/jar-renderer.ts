import { fragment, vertex } from "./jar-materials";
import { CAPACITY, COIN_HEIGHT, COIN_RADIUS, type Coin, type JarEffects } from "./jar-motion";

export interface JarRenderer {
  draw(coins: Coin[], lift: number, tilt: number, moving: boolean, effects: JarEffects): void;
  dispose(): void;
}

// Radius and height of the profile, swept around Y from the base to the top.
type Profile = [number, number][];
const jar: Profile = [
  [0, .12], [.8, .12], [.9, .116], [.945, .067], [.953, .058], [.978, .079], [.997, .137],
  [1, .19], [1, .23], [1, 1.52], [.998, 1.56], [.985, 1.625], [.954, 1.685],
  [.91, 1.725], [.808, 1.787], [.788, 1.814], [.787, 1.831], [.807, 1.842],
  [.808, 1.863], [.789, 1.88], [.789, 1.92], [0, 1.92],
];
const lid: Profile = [
  [0, 1.89], [.811, 1.89], [.84, 1.895], [.855, 1.912], [.855, 1.93],
  [.849, 1.938], [.834, 1.942], [.834, 1.956], [.835, 2.073],
  [.831, 2.091], [.816, 2.109], [.79, 2.119], [.765, 2.12], [.745, 2.116],
  [.726, 2.097], [.712, 2.096], [.696, 2.117], [.685, 2.12], [0, 2.12],
];
const coinFace: Profile = [
  [0, .4], [.805, .4], [.855, .29], [.91, .5], [.965, .5], [1, .32],
];
const coin: Profile = [...coinFace.map(([r, y]): [number, number] => [r, -y]), ...coinFace.slice().reverse()]
  .map(([r, y]): [number, number] => [r * COIN_RADIUS, y * COIN_HEIGHT]);

function revolve(profile: Profile, steps: number) {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const [j, [radius, y]] of profile.entries()) {
    const [r0, y0] = profile[j - 1] ?? profile[j];
    const [r1, y1] = profile[j + 1] ?? profile[j];
    const length = Math.hypot(y1 - y0, r1 - r0);
    const radial = (y1 - y0) / length;
    for (let i = 0; i <= steps; i++) {
      const theta = i / steps * 2 * Math.PI;
      const s = Math.sin(theta), c = Math.cos(theta);
      vertices.push(radius * s, y, radius * c, radial * s, (r0 - r1) / length, radial * c);
      if (j && i) {
        const d = j * (steps + 1) + i, b = d - steps - 1;
        indices.push(b - 1, b, d - 1, d - 1, b, d);
      }
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

// Texture atlas. Upper left is a height mask for the minted faces, lower half
// is the paper label. The amount is the same localized string as in the ledger.
function makeDecal(label: string, amount: string, negative: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.save();
  ctx.scale(1.6, 1);
  ctx.font = "bold 185px Georgia, serif";
  ctx.fillText("1", 160, 212);
  for (let i = 0; i < 36; i++) {
    const a = i * Math.PI / 18;
    ctx.beginPath();
    ctx.arc(160 + Math.sin(a) * 106, 160 + Math.cos(a) * 106, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = "#fffaec";
  ctx.fillRect(0, 320, 1024, 320);
  ctx.fillStyle = "#887452";
  ctx.font = "600 75px 'Geist Variable', system-ui, sans-serif";
  ctx.fillText(label, 512, 432, 847);
  ctx.fillStyle = negative ? "#a13314" : "#232428";
  ctx.font = "700 130px 'Geist Variable', system-ui, sans-serif";
  ctx.fillText(amount, 512, 563, 904);
  return canvas;
}

/** The canvases are small. A single instanced draw handles every coin, even when full. */
export function createJar(canvas: HTMLCanvasElement, label: string, amount: string, negative: boolean): JarRenderer | null {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!context) return null;
  const gl = context;
  const cleanup: (() => void)[] = [];
  const dispose = () => {
    cleanup.splice(0).forEach((fn) => fn());
    if (!gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
  };

  function program(source: string) {
    const handle = gl.createProgram()!;
    cleanup.push(() => gl.deleteProgram(handle));
    for (const [kind, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, source]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? "Jar shader failed");
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(handle) ?? "Jar link failed");
    return handle;
  }

  function buffer(target: number) {
    const handle = gl.createBuffer();
    gl.bindBuffer(target, handle);
    cleanup.push(() => gl.deleteBuffer(handle));
    return handle;
  }

  function mesh(profile: Profile, sides: number, instances?: WebGLBuffer) {
    const { vertices, indices } = revolve(profile, sides);
    const vao = gl.createVertexArray();
    cleanup.push(() => gl.deleteVertexArray(vao));
    gl.bindVertexArray(vao);
    buffer(gl.ELEMENT_ARRAY_BUFFER);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    buffer(gl.ARRAY_BUFFER);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    for (let i = 0; i < (instances ? 4 : 2); i++) {
      if (i === 2) gl.bindBuffer(gl.ARRAY_BUFFER, instances!);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, (i % 2) * 12);
      if (i >= 2) gl.vertexAttribDivisor(i, 1);
    }
    return (count = 1) => {
      gl.bindVertexArray(vao);
      gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, count);
    };
  }

  function texture(unit: number) {
    const handle = gl.createTexture();
    cleanup.push(() => gl.deleteTexture(handle));
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return handle;
  }

  try {
    const main = program(fragment);
    const depth = program("#version 300 es\nvoid main() {}");
    const instances = buffer(gl.ARRAY_BUFFER)!;
    const data = new Float32Array(CAPACITY * 6);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    const drawCoins = mesh(coin, 20, instances);
    // A plain cylinder casts nearly the same shadow as the embossed coin.
    const half = COIN_HEIGHT / 2;
    const drawShadows = mesh([
      [0, -half], [COIN_RADIUS, -half], [COIN_RADIUS, half], [0, half],
    ], 14, instances);
    const drawLid = mesh(lid, 144);
    const drawDiamond = mesh([[0, -.13], [.165, .035], [.16, .05], [.093, .119], [0, .119]], 9);
    const drawJar = mesh(jar, 128);
    const part = gl.getUniformLocation(main, "part");
    const pose = gl.getUniformLocation(main, "pose");
    const renderScale = gl.getUniformLocation(main, "renderScale");
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(depth);
    gl.uniform1i(gl.getUniformLocation(depth, "shadowPass"), 1);
    gl.useProgram(main);
    gl.uniform1f(gl.getUniformLocation(main, "radius"), COIN_RADIUS);
    gl.uniform1i(gl.getUniformLocation(main, "decal"), 0);
    gl.uniform1i(gl.getUniformLocation(main, "shadows"), 1);
    gl.uniform1i(gl.getUniformLocation(main, "scene"), 2);
    texture(0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, makeDecal(label, amount, negative));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

    // Shadow map from the key light. Only the coins cast onto each other.
    const shadow = texture(1);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 512, 512);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    const map = gl.createFramebuffer();
    cleanup.push(() => gl.deleteFramebuffer(map));
    gl.bindFramebuffer(gl.FRAMEBUFFER, map);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error("No shadow buffer");
    texture(2);
    const { width, height } = canvas;
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);

    return {
      draw(coins, lift, tilt, moving, { open, diamond }) {
        // Halve the pixel workload in flight, then restore the full-size label.
        const scale = moving ? .7 : 1;
        if (canvas.width !== Math.round(width * scale)) {
          canvas.width = Math.round(width * scale);
          canvas.height = Math.round(height * scale);
        }
        // Front to back lets the depth test skip hidden faces in a full jar.
        [...coins].sort((a, b) => b.z - a.z).forEach(({ x, y, z, rx, ry, rz }, i) => {
          data.set([x, y, z, rx, ry, rz], i * 6);
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
        gl.useProgram(depth);
        gl.bindFramebuffer(gl.FRAMEBUFFER, map);
        gl.viewport(0, 0, 512, 512);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        drawShadows(coins.length);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(main);
        gl.uniform1f(renderScale, scale);
        gl.uniform2f(pose, lift, tilt);
        gl.uniform1i(part, 3);
        gl.cullFace(gl.FRONT);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        drawJar();
        gl.disable(gl.BLEND);
        gl.cullFace(gl.BACK);
        gl.uniform1i(part, 1);
        drawCoins(coins.length);
        if (!open) {
          gl.uniform1i(part, 2);
          drawLid();
        }
        if (diamond) {
          gl.uniform1i(part, 5);
          gl.vertexAttrib3f(2, diamond.x, diamond.y, diamond.z);
          gl.vertexAttrib3f(3, diamond.rx, diamond.ry, diamond.rz);
          drawDiamond();
          gl.vertexAttrib3f(2, 0, 0, 0);
          gl.vertexAttrib3f(3, 0, 0, 0);
        }
        // Refract the back wall and the pile through the front layer of glass.
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, canvas.width, canvas.height);
        gl.uniform1i(part, 4);
        drawJar();
      },
      dispose,
    };
  } catch (error) {
    dispose();
    console.warn("Falling back to the 2D budget jar", error);
    return null;
  }
}
