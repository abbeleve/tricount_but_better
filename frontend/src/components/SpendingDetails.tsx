import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSpendingCategories, useSpendingExpenses } from "../hooks/queries";
import { todayLocal } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { spendingParams, type SpendingScope } from "../lib/spending";
import { spendingDate } from "../lib/spending-format";
import { Button, ErrorState, Money, Skeleton } from "./ui";

interface Range {
  scope: SpendingScope;
  start: string;
  end: string;
  label: string;
}

function ExpenseDialog({ scope, start, end, label, category, onClose }: Range & {
  category?: string; onClose: () => void;
}) {
  const { t, language } = useI18n();
  const { teamId, person, currency } = scope;
  const query = useSpendingExpenses(teamId, spendingParams(start, end, todayLocal(), person, category));
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return <dialog ref={ref} aria-labelledby={titleId} onCancel={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    className="fixed inset-0 m-auto max-h-[85dvh] w-[min(92vw,30rem)] overflow-hidden rounded-card border border-line bg-overlay p-0 text-body backdrop:bg-black/50">
    <div className="flex max-h-[84dvh] flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-line p-4">
        <div className="min-w-0 break-words">
          <h3 id={titleId} className="font-semibold">{label}</h3>
          <p className="mt-1 text-[13px] text-muted">{person
            ? `${t(person.measure === "share" ? "Who it was for" : "Who paid")} · ${person.name}`
            : t("Team total")}</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>{t("Close")}</Button>
      </header>
      {query.isPending ? <Skeleton className="m-4 h-20" />
        : query.isError ? <ErrorState message={t("Could not load spending.")} onRetry={() => query.refetch()} />
        : !query.data.length ? <p className="p-4 text-sm text-muted">{t("No expenses for this period.")}</p>
        : <>
          <ul className="divide-y divide-line overflow-y-auto overscroll-contain">
            {query.data.map((expense) => <li key={expense.id}>
              <Link to={`/teams/${expense.team_id}/expenses/${expense.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-surface-2">
                <span className="min-w-0">
                  <span className="block break-words font-medium underline underline-offset-4">{expense.title}</span>
                  <span className="mt-1 block text-xs text-muted">
                    {spendingDate(expense.spent_at, language, { year: "numeric" })}
                    {expense.team_id !== teamId && ` · ${t("Personal expenses")}`}
                  </span>
                </span>
                <Money minor={expense.total} currency={currency} className="shrink-0" />
              </Link>
            </li>)}
          </ul>
          <div className="flex justify-between gap-3 border-t border-line p-4 text-sm font-semibold">
            {t("Total")}<Money minor={query.data.reduce((sum, e) => sum + e.total, 0)} currency={currency} />
          </div>
        </>}
    </div>
  </dialog>;
}

export function SpendingDetails({ children, className, ...range }: Range & {
  children: ReactNode; className: string; category?: string;
}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" className={className} onClick={() => setOpen(true)}>
      {children}
    </button>
    {open && <ExpenseDialog {...range} onClose={() => setOpen(false)} />}
  </>;
}

export function SpendingCategories({ scope, start, end, label }: Range) {
  const { t } = useI18n();
  const query = useSpendingCategories(scope.teamId, spendingParams(start, end, todayLocal(), scope.person));
  const scale = Math.max(1, ...(query.data ?? []).map((row) => Math.abs(row.total)));
  return <section className="mt-5 border-t border-line pt-4">
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h4 className="text-sm font-semibold">{t("By category")}</h4>
      <span className="text-xs text-muted">{scope.person?.name ?? t("Everyone")} · {label}</span>
    </div>
    {query.isPending ? <Skeleton className="h-20 w-full" />
      : query.isError ? <ErrorState message={t("Could not load spending.")} onRetry={() => query.refetch()} />
      : !query.data.length ? <p className="text-sm text-muted">{t("No expenses for this period.")}</p>
      : <ul>{query.data.map((row) => {
        const name = row.category_id ? row.name : t("No category");
        const category = row.category_id ?? "none";
        const title = row.personal ? `${name} · ${t("Personal expenses")}` : name;
        return <li key={category}>
          <SpendingDetails scope={scope} start={start} end={end} label={`${title} · ${label}`} category={category}
            className="block w-full rounded-control px-2 py-2 text-left text-sm hover:bg-surface-2">
            <span className="mb-1.5 flex items-center justify-between gap-3">
              <span className="min-w-0 break-words">{row.emoji} {title}</span>
              <span className="shrink-0"><Money minor={row.total} currency={scope.currency} />
                <span aria-hidden="true" className="ml-2 text-muted">›</span>
              </span>
            </span>
            <span className="track block h-1.5 rounded-full bg-surface-2">
              {row.total !== 0 && <span className="block h-full rounded-full bg-chart-bar"
                style={{ width: `${Math.max(1, Math.abs(row.total) / scale * 100)}%` }} />}
            </span>
          </SpendingDetails>
        </li>;
      })}</ul>}
  </section>;
}
