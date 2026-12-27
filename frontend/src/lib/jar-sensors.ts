import { gravity, shakeDetector } from "./jar-motion";

type Sensor = { requestPermission?: () => Promise<string> };
export type SensorStart = "auto" | "manual";

// WebKit requires a user gesture for sensor access. Request both permissions
// before awaiting either one, and keep tilt if only motion was denied.
async function permission(sensor: Sensor | undefined, start: SensorStart): Promise<boolean> {
  if (!sensor) return false;
  // On entry just listen. This also covers previously granted permission on iOS.
  if (start === "auto") return true;
  try {
    return !sensor.requestPermission || await sensor.requestPermission() === "granted";
  } catch {
    return false;
  }
}

/** Short metallic impacts at take-off and landing. Nothing plays on opt-in. */
function coinSound() {
  try {
    const audio = new AudioContext();
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * .84), audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (const impact of [.01, .05, .105, .49, .56, .59, .66]) {
      const start = Math.round(audio.sampleRate * impact);
      const pitch = (1550 + Math.random() * 800) * 2 * Math.PI;
      for (let i = start; i < samples.length && i < start + .16 * audio.sampleRate; i++) {
        const t = (i - start) / audio.sampleRate;
        const ring = Math.sin(pitch * t) + .42 * Math.sin(2.31 * pitch * t);
        samples[i] += .095 * ring * Math.exp(-34 * t);
      }
    }
    let active: AudioBufferSourceNode | undefined;
    return {
      resume() {
        if (audio.state === "suspended") void audio.resume().catch(() => {});
      },
      play() {
        if (audio.state !== "running") return;
        active = audio.createBufferSource();
        active.buffer = buffer;
        active.connect(audio.destination);
        active.start();
      },
      silence() { active?.stop(); active = undefined; },
      close() { void audio.close().catch(() => {}); },
    };
  } catch {
    // Audio is optional. The animation and haptics still work.
    return undefined;
  }
}

export type SensorState = "off" | "pending" | "on" | "tilt" | "blocked";

/** Manual activation must run directly in the phone button's click handler. */
export function watchJarSensors(
  host: HTMLElement,
  lean: (value: number) => void,
  shuffle: () => boolean,
  report: (state: SensorState) => void,
  start: SensorStart,
) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let sound: ReturnType<typeof coinSound>;
  let detect = shakeDetector();
  let disposed = false, inView = true, hasTilt = false, pending = true;
  let timer = 0;
  const visible = () => !disposed && inView && !document.hidden && !reduced.matches;

  // Motion works before the first tap. Some browsers require a tap for sound.
  function unlockAudio() {
    if (!visible()) return;
    sound ??= coinSound();
    sound?.resume();
  }

  function unavailable() {
    stop();
    report(start === "auto" ? "off" : "blocked");
  }

  function visibility() {
    window.clearTimeout(timer);
    if (visible()) {
      // Some browsers expose the event constructor but send only null readings.
      if (pending) timer = window.setTimeout(() => {
        if (!hasTilt) { unavailable(); return; }
        pending = false;
        window.removeEventListener("devicemotion", motion);
        sound?.close();
        sound = undefined;
        report("tilt");
      }, 4000);
      return;
    }
    detect = shakeDetector();
    lean(0);
    sound?.silence();
  }
  const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    visibility();
  });

  function orient(event: DeviceOrientationEvent) {
    if (!visible() || event.beta === null || event.gamma === null) return;
    hasTilt = true;
    lean(gravity(event.beta, event.gamma, window.screen.orientation?.angle ?? window.orientation ?? 0));
  }

  function motion(event: DeviceMotionEvent) {
    if (!visible()) return;
    const shake = detect(event, performance.now());
    if (shake === null) return;
    if (pending) {
      pending = false;
      window.clearTimeout(timer);
      document.addEventListener("click", unlockAudio, true);
      report("on");
    }
    if (shake && shuffle()) {
      sound ??= coinSound();
      sound?.play();
      navigator.vibrate?.(18);
    }
  }

  function stop() {
    if (disposed) return;
    disposed = true;
    window.clearTimeout(timer);
    observer?.disconnect();
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("click", unlockAudio, true);
    reduced.removeEventListener("change", reduce);
    window.removeEventListener("devicemotion", motion);
    window.removeEventListener("deviceorientation", orient);
    sound?.close();
    lean(0);
  }
  function reduce() {
    if (reduced.matches) { stop(); report("off"); }
  }

  reduced.addEventListener("change", reduce);
  if (start === "manual" && typeof window.DeviceMotionEvent !== "undefined") unlockAudio();
  void Promise.all([
    permission(window.DeviceMotionEvent as Sensor, start),
    permission(window.DeviceOrientationEvent as Sensor, start),
  ]).then(([canShake, canTilt]) => {
    if (disposed) return;
    if (!canShake && !canTilt) { unavailable(); return; }
    observer?.observe(host);
    document.addEventListener("visibilitychange", visibility);
    if (canShake) window.addEventListener("devicemotion", motion);
    if (canTilt) window.addEventListener("deviceorientation", orient);
    visibility();
  });
  return stop;
}
