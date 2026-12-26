import { useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import { budgetDays, chartDomain } from "../lib/spending";
import { compactMoney, spendingDate } from "../lib/spending-format";
import type { Budget } from "../lib/types";
import { Card, Money, cx } from "./ui";

export function BudgetChart({ month, budget, currency }: {
  month: string; budget: Budget; currency: string;
}) {
  const { t, language } = useI18n();
  const days = budgetDays(month, budget);
  const [picked, setPicked] = useState<string>();
  const active = days.filter((day) => day.income || day.hasExpenses);
  const selected = days.find((day) => day.date === picked) ?? active.at(-1) ?? days[0];
  const scroller = useRef<HTMLDivElement>(null);
  const hasData = active.length > 0;
  useLayoutEffect(() => {
    const element = scroller.current;
    const button = element?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!element || !button) return;
    if (button.offsetLeft < element.scrollLeft ||
      button.offsetLeft + button.offsetWidth > element.scrollLeft + element.clientWidth) {
      element.scrollLeft = button.offsetLeft - (element.clientWidth - button.offsetWidth) / 2;
    }
  }, [hasData, selected.date]);

  const { min, max } = chartDomain(days.flatMap((day) => [day.income, day.spent]));
  const y = (value: number) => 100 * (max - value) / (max - min);
  const ticks = Array.from({ length: 4 }, (_, i) => min + (max - min) * i / 3);
  const dateLabel = (date: string) => spendingDate(date, language, { month: "long" });
  const series = [
    { key: "income", label: t("Income"), color: "bg-[var(--chart-person-3)]" },
    { key: "spent", label: t("Expenses"), color: "bg-chart-spending" },
  ] as const;

  return <Card className="min-w-0 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-sm font-semibold text-body">{t("Income and expenses by day")}</h3>
      <div className="flex gap-4 text-xs text-muted">
        {series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className={cx("h-3 w-2 rounded-sm", s.color)} />{s.label}
        </span>)}
      </div>
    </div>
    {!hasData ? <p className="mt-4 text-sm text-muted">{t("No income or expenses this month.")}</p> : <>
      <div className="mt-6 flex">
        <div className="relative h-44 w-16 shrink-0 text-[11px] text-muted">
          {ticks.map((tick, i) => <span key={i} style={{ top: `${y(tick)}%` }}
            className="absolute right-2 -translate-y-1/2 whitespace-nowrap">{compactMoney(tick, currency, language)}</span>)}
        </div>
        <div ref={scroller} className="relative min-w-0 flex-1 overflow-x-auto pb-2">
          <div className="relative flex" style={{ minWidth: days.length * 30 }}>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-44">
              {ticks.map((tick, i) => <div key={i} className="absolute inset-x-0 h-px bg-line" style={{ top: `${y(tick)}%` }} />)}
              <div className="absolute inset-x-0 h-px bg-line-strong" style={{ top: `${y(0)}%` }} />
            </div>
            {days.map((day, i) => <button key={day.date} type="button" aria-pressed={selected === day}
              aria-label={`${dateLabel(day.date)} · ${series.map((s) => `${s.label} ${formatMoney(day[s.key], currency)}`).join(", ")}`}
              onClick={() => setPicked(day.date)} onFocus={() => setPicked(day.date)}
              className={cx("relative flex-1 rounded-control hover:bg-surface-2/50 focus-visible:-outline-offset-2",
                selected === day && "bg-surface-2/75")}>
              <span className="relative block h-44">
                {series.map((s, j) => day[s.key] !== 0 && <span key={s.key}
                  className={cx("absolute w-[33%] rounded-[2px]", s.color, j ? "left-[53%]" : "right-[53%]")}
                  style={{
                    ...(day[s.key] < 0 ? { top: `${y(0)}%` } : { bottom: `${100 - y(0)}%` }),
                    height: `max(2px, ${Math.abs(y(day[s.key]) - y(0))}%)`,
                  }} />)}
              </span>
              <span className={cx("mt-2 block text-[11px]", selected === day ? "font-semibold text-body" : "text-muted")}>{i + 1}</span>
            </button>)}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-2 rounded-control bg-surface-2 px-3 py-2.5 text-xs text-muted"
        aria-live="polite">
        <span className="font-medium text-body">{dateLabel(selected.date)}</span>
        {series.map((s) => <span key={s.key}>{s.label} <Money minor={selected[s.key]} currency={currency} className="ml-1 font-medium" /></span>)}
      </div>
    </>}
  </Card>;
}
