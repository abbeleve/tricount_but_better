import { useEffect, useState } from "react";
import { createExpenseTaps } from "../lib/expense-taps";
import type { ReactionEmoji } from "../lib/types";

export const reactionChoices = [
  ["💀", "Skull"], ["🤨", "Raised eyebrow"], ["🔥", "Fire"], ["🗿", "Moai"],
] as const;

/** One preferred reaction per account on this device, shared by all rows. */
export function useExpenseTaps(userId?: string) {
  const [taps] = useState(createExpenseTaps);
  const key = `tbb.quickReaction.${userId}`;
  const [favorite, setFavorite] = useState<ReactionEmoji>(() => {
    try {
      const saved = userId && localStorage.getItem(key);
      return reactionChoices.find(([emoji]) => emoji === saved)?.[0] ?? "🔥";
    } catch { return "🔥"; }
  });

  function remember(emoji: ReactionEmoji) {
    setFavorite(emoji);
    try { if (userId) localStorage.setItem(key, emoji); } catch { /* private browsing */ }
  }

  useEffect(() => {
    if (!userId) return;
    const { cancel } = taps;
    function pointerDown(event: PointerEvent) {
      if (event.isPrimary && event.button === 0 && event.target instanceof Element &&
          event.target.closest("[data-expense-tap]")) taps.press(event.timeStamp);
      else cancel();
    }
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointercancel", cancel, true);
    document.addEventListener("scroll", cancel, true);
    document.addEventListener("keydown", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointercancel", cancel, true);
      document.removeEventListener("scroll", cancel, true);
      document.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [taps, userId]);

  return { ...taps, favorite, remember };
}
