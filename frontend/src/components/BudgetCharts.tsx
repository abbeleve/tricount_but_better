import { budgetSeries } from "../lib/budget";
import { todayLocal } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import { spendingDate } from "../lib/spending-format";
import type { BudgetDay } from "../lib/types";
import { TimeSeriesChart } from "./SpendingCharts";
import { Card } from "./ui";

export function BudgetCharts({ history, month, currency }: {
  history: BudgetDay[]; month: string; currency: string;
}) {
  const { t, language } = useI18n();
  const { months, daily, hasActivity } = budgetSeries(history, month, todayLocal());
  const amounts = months.flatMap((row) => [row.income, row.spent]);
  const min = Math.min(0, ...amounts), max = Math.max(0, ...amounts);
  const scale = 100 / (max - min || 1);
  const balanceTitle = t("Balance by day");
  return <div className="grid gap-3 lg:grid-cols-2">
    <Card className="min-w-0 p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-body">{t("Income and expenses")}</h3>
      <p className="mb-4 mt-1 text-[13px] text-muted">{t("Six months ending with the selected month.")}</p>
      {history.length === 0 ? <p className="py-4 text-sm text-muted">{t("No transactions in this period.")}</p> :
        <table className="w-full table-fixed text-left text-xs">
          <caption className="sr-only">{t("Income and expenses")}</caption>
          <thead className="text-muted"><tr>
            <th scope="col" className="w-1/4 font-medium">{t("Month")}</th>
            <th scope="col" className="px-2 font-medium">{t("Income")}</th>
            <th scope="col" className="px-2 font-medium">{t("Expenses")}</th>
          </tr></thead>
          <tbody className="divide-y divide-line">{months.map((row) => <tr key={row.month}>
            <th scope="row" className="py-2 font-medium">{spendingDate(`${row.month}-01`, language, { day: undefined, month: "short", year: "numeric" })}</th>
            {(["income", "spent"] as const).map((field) => <td key={field} className="px-2 py-2">
              <span className="tabular break-words">{formatMoney(row[field], currency)}</span>
              <div aria-hidden="true" className="relative mt-1 h-1.5 rounded-full bg-surface-2">
                <span className="absolute inset-y-0 rounded-full" style={{
                  background: field === "income" ? "var(--positive-mark)" : "var(--chart-spending)",
                  left: `${(Math.min(0, row[field]) - min) * scale}%`, width: `${Math.abs(row[field]) * scale}%`,
                }} />
                {min < 0 && <span className="absolute -inset-y-0.5 w-px bg-line-strong" style={{ left: `${-min * scale}%` }} />}
              </div>
            </td>)}
          </tr>)}</tbody>
        </table>}
    </Card>
    <Card className="min-w-0 p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-body">{balanceTitle}</h3>
      <p className="mb-4 mt-1 text-[13px] text-muted">{t("Income minus expenses since the start of the selected month.")}</p>
      {hasActivity ? <TimeSeriesChart period="month" label={balanceTitle} currency={currency} stepped
        hint={t("Tap or focus a day to see its closing balance.")}
        lines={[{ id: "balance", name: t("Closing balance"), color: "var(--chart-spending)", buckets: daily }]} />
        : <p className="py-4 text-sm text-muted">{t("No transactions this month.")}</p>}
    </Card>
  </div>;
}
