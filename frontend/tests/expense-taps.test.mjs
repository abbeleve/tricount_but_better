import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/expense-taps.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { createExpenseTaps } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { click, cancel, press } = createExpenseTaps();
  const actions = [];
  function tap(id, timeStamp, props = {}) {
    let prevented = false;
    const event = {
      timeStamp, clientX: 100, clientY: 100, detail: 1, button: 0,
      preventDefault() { prevented = true; }, ...props,
    };
    click(id, event, () => actions.push("open " + id), () => actions.push("react " + id));
    return prevented;
  }
  return { tap, press, cancel, actions, tick: (ms) => t.mock.timers.tick(ms) };
}

test("A single tap opens the expense once after a short wait", (t) => {
  const { tap, tick, actions } = setup(t);
  assert.equal(tap("a", 0), true);
  tick(200);
  assert.deepEqual(actions, []);
  tick(100);
  assert.deepEqual(actions, ["open a"]);
});

test("Two close taps or mouse clicks react once without opening the expense", (t) => {
  const { tap, tick, actions } = setup(t);
  for (const [id, detail] of [["touch", 1], ["mouse", 2]]) {
    tap(id, 10);
    tick(180);
    assert.equal(tap(id, 190, { detail, clientX: 115, clientY: 107 }), true);
    assert.equal(actions.at(-1), "react " + id);
    tick(500);
  }
  assert.deepEqual(actions, ["react touch", "react mouse"]);
});

test("A second finger press inside the window keeps the editor closed until release", (t) => {
  const { tap, press, tick, actions } = setup(t);
  tap("a", 0);
  tick(240);
  press(240);
  tick(80);
  assert.deepEqual(actions, []);
  tap("a", 320);
  tick(500);
  assert.deepEqual(actions, ["react a"]);
});

test("A different expense, a distant tap or a delayed event only opens the last target", (t) => {
  const { tap, tick, actions } = setup(t);
  tap("a", 10);
  tap("b", 65);
  tick(300);
  tap("c", 400);
  tap("c", 450, { clientX: 124, clientY: 124 });
  tick(300);
  tap("d", 800);
  tap("d", 1250); // A blocked event loop can delay timer delivery.
  tick(300);
  assert.deepEqual(actions, ["open b", "open c", "open d"]);
});

test("Scrolling or unmounting cancels both the timeout and the first tap", (t) => {
  const { tap, tick, cancel, actions } = setup(t);
  tap("a", 10);
  cancel();
  tap("a", 120);
  cancel();
  tick(500);
  assert.deepEqual(actions, []);
});

test("Keyboard, modified, non-primary and previously handled clicks keep their normal behavior", (t) => {
  const { tap, tick, actions } = setup(t);
  for (const event of [
    { detail: 0 }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { altKey: true },
    { button: 1 }, { button: 2 }, { defaultPrevented: true },
  ]) {
    tap("a", 0);
    assert.equal(tap("a", 100, event), false);
    tick(500);
  }
  assert.deepEqual(actions, []);
});
