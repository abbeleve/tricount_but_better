import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useSpendingCategories, useSpendingExpenses } from "../hooks/queries";
import { todayLocal } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { expenseAnchor, expensePosition, spendingParams, type ExpenseAnchor, type SpendingScope } from "../lib/spending";
import { spendingDate } from "../lib/spending-format";
import { Button, ErrorState, Money, Skeleton } from "./ui";
import { ProductEquivalent } from "./ProductEquivalent";

interface Range {
  scope: SpendingScope;
  start: string;
  end: string;
  label: string;
}

type ExpenseRange = Omit<Range, "scope"> & { category?: string };

function ExpenseList({ scope, start, end, label, category }: Range & { category?: string }) {
  const { t, language } = useI18n();
  const { teamId, person, currency } = scope;
  const query = useSpendingExpenses(teamId, spendingParams(start, end, todayLocal(), person, category));
  return <section className="border-t border-line">
    <h4 className="flex items-baseline justify-between gap-2 bg-surface-2 px-3 py-2 text-[13px] font-semibold">
      <span className="min-w-0 break-words">{label}</span>
      {query.data && <Money minor={query.data.reduce((sum, e) => sum + e.total, 0)} currency={currency} className="shrink-0" />}
    </h4>
    {query.isPending ? <Skeleton className="m-3 h-10" />
      : query.isError ? <ErrorState message={t("Could not load spending.")} onRetry={() => query.refetch()} />
      : !query.data.length ? <p className="p-3 text-xs text-muted">{t("No expenses for this period.")}</p>
      : <ul className="divide-y divide-line">
        {query.data.map((expense) => <li key={expense.id}>
          <Link to={`/teams/${expense.team_id}/expenses/${expense.id}`}
            className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-surface-2">
            <span className="min-w-0">
              <span className="block break-words font-medium underline underline-offset-4">{expense.title}</span>
              <span className="mt-1 block text-xs text-muted">
                {spendingDate(expense.spent_at, language, { year: "numeric" })}
              </span>
            </span>
            <Money minor={expense.total} currency={currency} className="shrink-0" />
          </Link>
        </li>)}
      </ul>}
  </section>;
}

export function ExpensePopover({ scope, ranges, anchor, setAnchor }: {
  scope: SpendingScope; ranges: ExpenseRange[]; anchor: ExpenseAnchor; setAnchor: (value: null) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const { person } = scope;
  useLayoutEffect(() => {
    const panel = ref.current!;
    const dismiss = () => setAnchor(null);
    const outside = (event: Event) => {
      if (!panel.contains(event.target as Node)) dismiss();
    };
    // A scroll that brought the trigger into view can dispatch its event
    // after the click. Only close if the trigger actually moved since opening.
    const origin = anchor.trigger.getBoundingClientRect();
    const onScroll = (event: Event) => {
      if (panel.contains(event.target as Node)) return;
      const current = anchor.trigger.getBoundingClientRect();
      if (current.top !== origin.top || current.left !== origin.left) dismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
        anchor.trigger.focus({ preventScroll: true });
      }
    };
    if (anchor.keyboard) panel.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [anchor, setAnchor]);

  return createPortal(
    <div ref={ref} role="dialog" aria-labelledby={titleId} tabIndex={-1}
      style={expensePosition(anchor, document.documentElement.clientWidth, window.innerHeight)}
      className="fixed z-[100] flex flex-col overflow-hidden rounded-card border border-line-strong bg-overlay text-body shadow-xl">
      <header className="flex shrink-0 items-center justify-between gap-2 py-1 pl-3 pr-1">
        <h3 id={titleId} className="min-w-0 truncate text-[13px] font-semibold">{person
          ? `${t(person.measure === "share" ? "Who it was for" : "Who paid")} · ${person.name}`
          : t(scope.personal ? "Personal expenses" : "Shared expenses")}</h3>
        <Button type="button" variant="ghost" size="sm" aria-label={t("Close")} onClick={() => {
          setAnchor(null);
          anchor.trigger.focus({ preventScroll: true });
        }}><span aria-hidden="true" className="text-lg">×</span></Button>
      </header>
      <div className="overflow-y-auto overscroll-contain">
        {ranges.map((range) => <ExpenseList key={range.start} scope={scope} {...range} />)}
      </div>
    </div>, document.body,
  );
}

export function SpendingDetails({ children, className, scope, ...range }: Range & {
  children: ReactNode; className: string; category?: string;
}) {
  const [anchor, setAnchor] = useState<ExpenseAnchor | null>(null);
  return <>
    <button type="button" aria-haspopup="dialog" aria-expanded={!!anchor} className={className}
      onClick={(event) => setAnchor(expenseAnchor(event.currentTarget, event.detail ? event : undefined))}>
      {children}
    </button>
    {anchor && <ExpensePopover scope={scope} ranges={[range]} anchor={anchor} setAnchor={setAnchor} />}
  </>;
}

export function SpendingCategories({ scope, start, end, label }: Range) {
  const { t } = useI18n();
  const query = useSpendingCategories(scope.teamId, spendingParams(start, end, todayLocal(), scope.person));
  const scale = Math.max(1, ...(query.data ?? []).map((row) => Math.abs(row.total)));
  return <section className="mt-5 border-t border-line pt-4">
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h4 className="text-sm font-semibold">{t("By category")}</h4>
      <span className="text-xs text-muted">{scope.person?.name ?? t(scope.personal ? "Personal expenses" : "Shared expenses")} · {label}</span>
    </div>
    {query.isPending ? <Skeleton className="h-20 w-full" />
      : query.isError ? <ErrorState message={t("Could not load spending.")} onRetry={() => query.refetch()} />
      : !query.data.length ? <p className="text-sm text-muted">{t("No expenses for this period.")}</p>
      : <ul>{query.data.map((row) => {
        const name = row.category_id ? row.name : t("No category");
        const category = row.category_id ?? "none";
        return <li key={category}>
          <SpendingDetails scope={scope} start={start} end={end} label={`${name} · ${label}`} category={category}
            className="block w-full rounded-control px-2 py-2 text-left text-sm hover:bg-surface-2">
            <span className="mb-1.5 flex items-center justify-between gap-3">
              <span className="min-w-0 break-words">{row.emoji} {name}</span>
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
    {query.isSuccess && query.data.some((row) => row.total > 0) &&
      <ProductEquivalent key={scope.teamId} teamId={scope.teamId} currency={scope.currency} rows={query.data} />}
  </section>;
}
