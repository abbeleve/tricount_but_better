const DOUBLE_TAP_MS = 270;
const RADIUS_PX = 32;

type Tap = Pick<MouseEvent,
  "timeStamp" | "clientX" | "clientY" | "button" | "detail" | "defaultPrevented" |
  "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "preventDefault"
>;

/** One controller per list so a second tap on another row supersedes the first. */
export function createExpenseTaps() {
  let pending: { id: string; at: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;

  function cancel() {
    if (pending) clearTimeout(pending.timer);
    pending = undefined;
  }

  // Don't navigate under a finger that's already started the second tap.
  // Its release must still be a click, close by, and on the same expense.
  function press(at: number) {
    if (!pending) return;
    if (at - pending.at > DOUBLE_TAP_MS) return cancel();
    clearTimeout(pending.timer);
    pending.at = at;
  }

  function click(id: string, event: Tap, open: () => void, react: () => void) {
    const first = pending;
    cancel();
    // Keyboard and assistive activation have detail 0. Touch clicks can both have detail 1.
    if (event.defaultPrevented || event.button !== 0 || event.detail === 0 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

    event.preventDefault();
    const { clientX: x, clientY: y, timeStamp: at } = event;
    if (first?.id === id && at >= first.at && at - first.at <= DOUBLE_TAP_MS &&
        Math.hypot(x - first.x, y - first.y) <= RADIUS_PX) {
      react();
      return;
    }

    const timer = setTimeout(() => {
      pending = undefined;
      open();
    }, DOUBLE_TAP_MS);
    pending = { id, x, y, at, timer };
  }

  return { press, click, cancel };
}
