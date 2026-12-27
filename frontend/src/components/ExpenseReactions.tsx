import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { keys } from "../hooks/queries";
import { api } from "../lib/api";
import { prefersReducedMotion } from "../lib/entrance";
import { useI18n } from "../lib/i18n";
import type { Expense, ExpenseList, ReactionEmoji, ReactionSummary } from "../lib/types";
import { cx } from "./ui";

const choices = [
  ["💀", "Skull"], ["🤨", "Raised eyebrow"], ["🔥", "Fire"], ["🗿", "Moai"],
] as const;

/** Separate from the row link so reacting never opens the expense editor. */
export function ExpenseReactions({ expense }: { expense: Expense }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  const { id, team_id: teamId, reactions } = expense;
  const save = useMutation({
    mutationFn: (emoji: ReactionEmoji | null) =>
      api<ReactionSummary>(`/teams/${teamId}/expenses/${id}/reaction`, {
        method: "PUT", body: { emoji },
      }),
    onSuccess: (summary) => {
      // Include cached search results. The ledger, shares and balances are unchanged.
      const patch = (item: Expense) => item.id === id ? { ...item, reactions: summary } : item;
      client.setQueriesData<ExpenseList>({ queryKey: keys.expenses(teamId) }, (list) =>
        list && { ...list, items: list.items.map(patch) });
      client.setQueryData<Expense>(keys.expense(teamId, id), (item) => item && patch(item));
    },
  });

  const selected = save.isPending ? save.variables : reactions.mine;
  const options = choices.map(([emoji, name]) => ({
    emoji, name,
    count: (reactions.counts[emoji] ?? 0) + Number(selected === emoji) - Number(reactions.mine === emoji),
  }));
  const total = options.reduce((sum, item) => sum + item.count, 0);
  const popular = options.filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
  const featured = selected ?? popular[0]?.emoji;
  const secondary = popular.find((item) => item.emoji !== featured)?.emoji;
  const label = t("Reactions to {expense}", { expense: expense.title });
  const error = t("Could not save your reaction. Try again.");

  useLayoutEffect(() => {
    const button = trigger.current;
    const panel = picker.current;
    if (!open || !button || !panel) return;

    // The card clips its children. The portal can also flip below the first visible row.
    const rect = button.getBoundingClientRect();
    const gap = 6;
    const above = rect.top - panel.offsetHeight - gap;
    const viewport = document.documentElement;
    const right = viewport.clientWidth - Math.max(rect.right, panel.offsetWidth + 8);
    panel.style.right = `${Math.max(8, right)}px`;
    const below = Math.min(rect.bottom + gap, viewport.clientHeight - panel.offsetHeight - 8);
    panel.style.top = `${above >= 8 ? above : Math.max(8, below)}px`;
    if (keyboard.current) {
      const current = panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      (current ?? panel.querySelector("button"))?.focus({ preventScroll: true });
    }

    const dismiss = () => setOpen(false);
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!button.contains(target) && !panel.contains(target)) dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
        button.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open, save.isError]);

  function choose(emoji: ReactionEmoji) {
    if (save.isPending) return;
    save.mutate(selected === emoji ? null : emoji, {
      onSuccess: () => {
        if (picker.current && keyboard.current) trigger.current?.focus({ preventScroll: true });
        setOpen(false);
        if (!prefersReducedMotion()) {
          trigger.current?.animate?.([
            { transform: "scale(.86)" }, { transform: "scale(1.2) rotate(-8deg)" }, { transform: "none" },
          ], { duration: 280, easing: "ease-out" });
        }
      },
    });
  }

  return <>
    <button ref={trigger} type="button" aria-expanded={open} aria-haspopup="dialog"
      aria-label={`${label} · ${total}`} title={save.isError ? error : label}
      className="group mr-1 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted sm:mr-2"
      onClick={(event) => {
        keyboard.current = event.detail === 0;
        setOpen(!open);
      }}>
      <span aria-hidden="true" className={cx(
        "relative grid size-8 place-items-center rounded-full transition-colors group-hover:bg-surface-2",
        selected && "bg-surface-2 ring-1 ring-line-strong",
        open && "bg-surface-2 text-body",
      )}>
        {featured ? (
          <span className={cx("flex leading-none", secondary ? "-space-x-1.5 text-base" : "text-[18px]")}>
            <span>{featured}</span>
            {secondary && <span>{secondary}</span>}
          </span>
        ) :
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13.5 2.6a9.5 9.5 0 1 0 7.9 8M8 14.5a4.8 4.8 0 0 0 8 0M18.5 2v6m-3-3h6" />
            <path d="M9 10h.01M15 10h.01" strokeWidth="2.6" />
          </svg>}
        {(total > 0 || save.isError) && <span className={cx(
          "absolute -right-1 -bottom-0.5 min-w-4 rounded-full px-1 text-[10px] font-semibold leading-4 tabular-nums",
          save.isError ? "bg-danger text-white" : "bg-ink text-ink-text",
        )}>{save.isError ? "!" : total > 99 ? "99+" : total}</span>}
      </span>
    </button>
    {open && createPortal(
      <div ref={picker} role="dialog" aria-label={label}
        className="fixed z-[100] w-max max-w-[calc(100vw-1rem)] rounded-[28px] border border-line bg-overlay p-1 text-body shadow-xl">
        <div className="flex items-center gap-1" aria-busy={save.isPending}>
          {options.map(({ emoji, name, count }) => {
            const active = selected === emoji;
            return <button type="button" key={emoji} aria-pressed={active} aria-label={`${t(name)} · ${count}`}
              title={active ? t("Remove reaction") : t(name)} aria-disabled={save.isPending}
              className={cx(
                "inline-flex h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-full px-2 transition aria-disabled:cursor-wait",
                "motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95",
                active ? "bg-ink text-ink-text" : "hover:bg-surface-2",
              )}
              onClick={() => choose(emoji)}>
              <span aria-hidden="true" className="text-[22px] leading-none">{emoji}</span>
              {count > 0 && <span className="text-xs font-medium tabular-nums">{count > 99 ? "99+" : count}</span>}
            </button>;
          })}
        </div>
        {save.isError && <p role="alert" className="max-w-56 px-3 py-1 text-xs text-danger">{error}</p>}
      </div>, document.body,
    )}
  </>;
}
