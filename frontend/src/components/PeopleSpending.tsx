import { useAuth } from "../hooks/useAuth";
import { useI18n } from "../lib/i18n";
import { formatMoney, previewEqualSplit } from "../lib/money";
import {
  SPENDING_MEASURES, type SpendingBucket, type SpendingMeasure, type SpendingPeople, type SpendingPeriod,
} from "../lib/spending";
import { spendingDate } from "../lib/spending-format";
import { Segmented } from "./Segmented";
import { Money, Select, cx } from "./ui";

const MEASURES = { paid: "Who paid", share: "Who it was for" };

export function PeopleFilters({ model, personal, measure, onMeasure, onPerson }: {
  model: SpendingPeople;
  personal: boolean;
  measure: SpendingMeasure;
  onMeasure: (measure: SpendingMeasure) => void;
  onPerson: (id: string) => void;
}) {
  const { t } = useI18n();
  return <div className="mb-4 flex flex-wrap items-center gap-2">
    <Segmented compact value={measure} onChange={onMeasure} label={t("What to count")}
      options={SPENDING_MEASURES.map((value) => ({
        value,
        label: value === "share"
          ? <><span className="max-sm:sr-only">{t(MEASURES.share)}</span><span aria-hidden="true" className="sm:hidden">{t("Shares")}</span></>
          : t(MEASURES.paid),
      }))} />
    <div className="min-w-0 max-w-full grow basis-26 sm:max-w-60">
      <Select aria-label={t("Whose spending")} value={model.chosen?.id ?? "all"}
        onChange={(event) => onPerson(event.target.value)}>
        <option value="all">{t("Everyone")}</option>
        {model.people.map((person) => (
          <option key={person.user_id} value={person.user_id}>{person.display_name}</option>
        ))}
        {model.others && <option value={model.others.id}>{model.others.name}</option>}
      </Select>
    </div>
    <p className="w-full text-xs text-muted">
      {t(personal && measure === "share"
        ? "Your share and guest shares on personal receipts."
        : measure === "share"
          ? "How much was spent on each person, whoever paid."
          : "How much each person paid themselves, whoever it was for.")}
    </p>
  </div>;
}

type PersonLine = SpendingPeople["lines"][number] & { total: number };

/** Shares of the selected ledger, even when the chart focuses on one person. */
export function PeopleSpending({ lines, chosen, onPerson, total, currency, personal }: {
  lines: PersonLine[];
  chosen?: string;
  onPerson: (id: string) => void;
  total: number;
  currency: string;
  personal: boolean;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const rows = [...lines].sort((a, b) => b.total - a.total);
  const percents = total > 0 && rows.every((row) => row.total >= 0)
    ? previewEqualSplit(100, rows.map((row) => row.total)) : null;
  const scale = Math.max(1, ...rows.map((row) => Math.abs(row.total)));

  return <section className="mt-5 border-t border-line pt-4">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h4 className="text-sm font-semibold text-body">{t(personal ? "You and guests" : "By person")}</h4>
      <p className="text-[12px] text-muted">{t(personal ? "Personal expenses" : "Team total")} <Money minor={total} currency={currency} className="ml-1 font-medium" /></p>
    </div>
    <ul className="flex flex-col gap-1">
      {rows.map((row, i) => <li key={row.id}>
        <button type="button" aria-pressed={chosen === row.id}
          onClick={() => onPerson(chosen === row.id ? "all" : row.id)}
          className={cx("block w-full rounded-control px-2 py-2 text-left transition-opacity hover:bg-surface-2",
            chosen && chosen !== row.id && !row.ids.includes(chosen) && "opacity-50 hover:opacity-100")}>
          <span className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="flex min-w-0 items-center gap-2 text-sm text-body">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: row.color }} />
              <span className="truncate">{row.name}</span>
              {row.id === user?.id && <span className="shrink-0 text-[12px] text-subtle">{t("you")}</span>}
              {!row.isMember && row.id !== "guests" && <span className="shrink-0 text-[12px] text-subtle">{t("left the team")}</span>}
            </span>
            <span className="ml-auto text-sm">
              <Money minor={row.total} currency={currency} />
              {percents && <span className="ml-2 inline-block w-9 text-right text-[12px] text-subtle tabular">{percents[i]}%</span>}
            </span>
          </span>
          <span className="track block h-2 w-full rounded-full bg-surface-2">
            {row.total !== 0 && <span className="block h-2 rounded-full"
              style={{ width: `${Math.max(Math.abs(row.total) / scale * 100, 1.5)}%`, background: row.color }} />}
          </span>
        </button>
      </li>)}
    </ul>
  </section>;
}

export function PeopleAmounts({ lines, period, currency }: {
  lines: (PersonLine & { buckets: SpendingBucket[] })[]; period: SpendingPeriod; currency: string;
}) {
  const { t, language } = useI18n();
  const columns = lines[0].buckets.filter((bucket) => bucket.total !== null);
  return <table className="w-full text-left text-[12px]">
    <caption className="sr-only">{t("Spending by person")}</caption>
    <thead className="text-muted"><tr>
      <th className="py-2 pr-3 font-medium">{t(period === "year" ? "Month" : "Day")}</th>
      {lines.map((line) => <th key={line.id} className="whitespace-nowrap py-2 pr-3 font-medium">{line.name}</th>)}
      <th className="py-2 font-medium">{t("Total")}</th>
    </tr></thead>
    <tbody className="divide-y divide-line">{columns.map((bucket, i) => <tr key={bucket.start}>
      <td className="whitespace-nowrap py-2 pr-3">{spendingDate(bucket.start, language, period === "year" ? { day: undefined, month: "short", year: "numeric" } : {})}</td>
      {lines.map((line) => <td key={line.id} className="whitespace-nowrap py-2 pr-3 tabular">{formatMoney(line.buckets[i].total ?? 0, currency)}</td>)}
      <td className="whitespace-nowrap py-2 tabular">{formatMoney(lines.reduce((sum, line) => sum + (line.buckets[i].total ?? 0), 0), currency)}</td>
    </tr>)}</tbody>
  </table>;
}
