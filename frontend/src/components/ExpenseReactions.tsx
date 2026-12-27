import { useMutation, useQueryClient } from "@tanstack/react-query";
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
export function ExpenseReactions({ expense, readOnly }: { expense: Expense; readOnly: boolean }) {
  const { t } = useI18n();
  const client = useQueryClient();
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

  if (!reactions || (readOnly && !Object.keys(reactions.counts).length)) return null;
  const selected = save.isPending ? save.variables : reactions.mine;
  return <div className="-mt-1 px-4 pb-3">
    <div role="group" aria-label={t("Reactions to {expense}", { expense: expense.title })}
      className="flex flex-wrap items-center gap-1">
      {choices.map(([emoji, name]) => {
        // Show the pending choice immediately. A failed request restores the last saved count.
        const active = selected === emoji;
        const count = (reactions.counts[emoji] ?? 0) + Number(active) - Number(reactions.mine === emoji);
        const label = `${t(name)} · ${count}`;
        const content = <>
          <span aria-hidden="true" className="text-base leading-none">{emoji}</span>
          {count > 0 && <span className="text-xs font-medium tabular-nums">{count}</span>}
        </>;
        if (readOnly) return count > 0 && <span key={emoji} role="img" aria-label={label}
          className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-1.5">
          {content}
        </span>;
        return <button key={emoji} type="button" aria-label={label} aria-pressed={active}
          title={active ? t("Remove reaction") : t(name)} disabled={save.isPending}
          className={cx(
            "inline-flex h-8 min-w-9 items-center justify-center gap-1 rounded-full border px-2 transition pointer-coarse:h-11 pointer-coarse:min-w-11",
            "enabled:active:scale-95 disabled:cursor-wait disabled:opacity-75",
            active ? "border-line-strong bg-ink text-ink-text hover:bg-ink-hover"
              : "border-transparent bg-surface-2 text-muted hover:border-line-strong hover:text-body",
          )}
          onClick={(event) => {
            if (!active && !prefersReducedMotion()) {
              event.currentTarget.animate?.([
                { transform: "scale(.92)" }, { transform: "translateY(-3px) scale(1.13) rotate(-6deg)" },
                { transform: "none" },
              ], { duration: 300, easing: "ease-out" });
            }
            save.mutate(active ? null : emoji);
          }}>
          {content}
        </button>;
      })}
    </div>
    {save.isError && <p role="alert" className="mt-1 text-xs text-danger">{t("Could not save your reaction. Try again.")}</p>}
  </div>;
}
