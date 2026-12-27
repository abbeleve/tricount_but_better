import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../lib/entrance";
import { useI18n } from "../lib/i18n";
import { mountJar } from "../lib/jar";
import { CAPACITY } from "../lib/jar-motion";
import { formatMoney } from "../lib/money";
import { budgetCoinCount } from "../lib/spending";
import type { BudgetTotals } from "../lib/types";
import { Card, Money, cx } from "./ui";

interface SummaryProps {
  totals: BudgetTotals;
  currency: string;
}

function BalanceJar({ totals, currency }: SummaryProps) {
  const { t } = useI18n();
  const host = useRef<HTMLSpanElement>(null);
  const jar = useRef<ReturnType<typeof mountJar> | null>(null);
  const count = budgetCoinCount(totals, CAPACITY);
  const label = t("Remaining overall");
  const amount = formatMoney(totals.remaining, currency);
  const negative = totals.remaining < 0;
  const action = t("Shake the jar");

  useLayoutEffect(() => {
    const scene = mountJar(host.current!, count, label, amount, negative);
    jar.current = scene;
    return () => {
      scene.dispose();
      jar.current = null;
    };
  }, [count, label, amount, negative]);

  return <button type="button" title={action} aria-label={`${label}: ${amount}. ${action}`}
    className="relative col-span-2 row-start-1 aspect-[9/8] w-full max-w-[21rem] cursor-pointer touch-manipulation justify-self-center rounded-control sm:col-span-1 sm:col-start-2"
    onClick={() => jar.current?.shake(prefersReducedMotion())}>
    <span ref={host} className="budget-jar peer absolute inset-0 block" aria-hidden="true" />
    <span className="hidden flex-col gap-1 peer-empty:flex">
      <span className="text-sm text-muted">{label}</span>
      <strong className="text-lg [overflow-wrap:anywhere]">{amount}</strong>
    </span>
  </button>;
}

export function BudgetSummary({ totals, currency }: SummaryProps) {
  const { t } = useI18n();
  return <Card className="min-w-0 overflow-hidden">
    <div className="grid grid-cols-2 items-center gap-y-2 px-3 pt-2 pb-5 text-center sm:grid-cols-[1fr_minmax(250px,36%)_1fr] sm:py-2">
      <BalanceJar totals={totals} currency={currency} />
      {(["income", "spent"] as const).map((field) => {
        const income = field === "income";
        return <div key={field} className={cx("min-w-0 px-1", !income && "border-l border-line sm:border-0")}>
          <div className="flex items-center justify-center gap-1.5 text-[13px] font-medium text-muted sm:text-sm">
            <svg viewBox="0 0 20 20" aria-hidden="true" className={cx("size-5", income ? "text-[var(--chart-person-3)]" : "text-chart-spending")}>
              <circle cx="10" cy="10" r="10" fill="currentColor" opacity=".14" />
              <path d={income ? "M14 6 6 14 M6 7V14H13" : "M6 14 14 6 M7 6H14V13"}
                stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
            {t(income ? "Income" : "Expenses")}
          </div>
          <Money minor={totals[field]} currency={currency}
            className="mt-1.5 block text-[15px] font-semibold [overflow-wrap:anywhere] sm:text-lg lg:text-2xl" />
        </div>;
      })}
    </div>
  </Card>;
}
