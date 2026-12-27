import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import vm from "node:vm";
import ts from "typescript";

async function compile(name) {
  const source = await readFile(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

const physics = {};
vm.runInNewContext(await compile("jar-motion"), { exports: physics });
const sensors = await compile("jar-sensors");

function phone(t, mode, answer = "denied") {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const requestPermission = t.mock.fn(async () => answer);
  const window = Object.assign(new EventTarget(), {
    DeviceMotionEvent: { requestPermission }, DeviceOrientationEvent: { requestPermission },
    screen: {}, matchMedia: () => new EventTarget(), setTimeout, clearTimeout,
  });
  const exports = {}, performance = { now: () => Date.now() };
  vm.runInNewContext(sensors, {
    exports, require: () => physics, window, document: new EventTarget(), navigator: {}, performance,
  });
  const states = [], slopes = [];
  const shuffle = t.mock.fn(() => true);
  const stop = exports.watchJarSensors(new EventTarget(), x => slopes.push(x), shuffle,
    state => states.push(state), mode);
  const readings = () => {
    window.dispatchEvent(Object.assign(new Event("deviceorientation"), { beta: 0, gamma: 30 }));
    for (const x of [16, -16]) {
      t.mock.timers.tick(80);
      window.dispatchEvent(Object.assign(new Event("devicemotion"), { acceleration: { x, y: 0, z: 0 } }));
    }
  };
  const disconnected = () => {
    for (const type of ["devicemotion", "deviceorientation"]) assert.equal(getEventListeners(window, type).length, 0);
  };
  return { requestPermission, shuffle, states, slopes, readings, stop, disconnected };
}

test("Already available readings enable tilt and motion without a permission prompt", async t => {
  const jar = phone(t, "auto");
  await setImmediate();
  jar.readings();
  assert.equal(jar.requestPermission.mock.callCount(), 0);
  assert.equal(jar.states.at(-1), "on");
  assert.equal(jar.shuffle.mock.callCount(), 1);
  assert.ok(jar.slopes.at(-1) > 0);
  jar.stop();
  jar.disconnected();
});

test("No sensor data during automatic startup quietly turns motion off", async t => {
  const jar = phone(t, "auto");
  await setImmediate();
  t.mock.timers.tick(5000);
  assert.equal(jar.requestPermission.mock.callCount(), 0);
  assert.deepEqual(jar.states, ["off"]);
  jar.disconnected();
});

test("A manual attempt asks for permission and reports denial", async t => {
  const jar = phone(t, "manual");
  await setImmediate();
  assert.ok(jar.requestPermission.mock.callCount() > 0);
  assert.deepEqual(jar.states, ["blocked"]);
  jar.disconnected();
});

test("A permission result after leaving Budget cannot reattach the sensors", async t => {
  const jar = phone(t, "manual", "granted");
  jar.stop();
  await setImmediate();
  jar.readings();
  t.mock.timers.tick(5000);
  assert.deepEqual(jar.states, []);
  assert.equal(jar.shuffle.mock.callCount(), 0);
  jar.disconnected();
});
