import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePeopleSpending, useSpending } from "../hooks/queries";
import { todayLocal } from "../lib/dates";
import { pluralRu, useI18n } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import {
  SPENDING_PERIODS, historyBuckets, periodBuckets, periodStart, shiftPeriod, spendingPeople, sumSpending,
  type SpendingBucket, type SpendingMeasure, type SpendingPeriod, type SpendingScope,
} from "../lib/spending";
import { periodLabel, spendingDate } from "../lib/spending-format";
import type { DailySpending, TeamDetail } from "../lib/types";
import { PeopleAmounts, PeopleFilters, PeopleSpending } from "./PeopleSpending";
import { PeriodPicker, Segmented } from "./Segmented";
import { SpendingChange, SpendingComparisonChart, SpendingHistoryChart, TimeSeriesChart } from "./SpendingCharts";
import { SpendingCategories } from "./SpendingDetails";
import { Button, Card, EmptyState, ErrorState, Money, PRESS, Skeleton, cx } from "./ui";

const CURRENT = { week: "This week", month: "This month", year: "This year" };
const PREVIOUS = { week: "Last week", month: "Last month", year: "Last year" };

type Selection = { period: SpendingPeriod; anchor: string };
type SelectPeriod = (period: SpendingPeriod, date?: string) => void;

/** Carry only the calendar across the switch. Reset people, popovers and
 * chart selections when leaving a ledger, even while the next one loads. */
export function SpendingTab({ team }: { team?: TeamDetail }) {
  const today = todayLocal();
  const [selection, setSelection] = useState<Selection>({ period: "month", anchor: today });
  return team && <LedgerSpending key={team.id} team={team} today={today} {...selection}
    selectPeriod={(period, anchor = today) => setSelection({ period, anchor })} />;
}

function LedgerSpending({ team, today, period, anchor, selectPeriod }: Selection & {
  team: TeamDetail; today: string; selectPeriod: SelectPeriod;
}) {
  const { t, language } = useI18n();
  const { currency, is_personal: personal } = team;
  const spending = useSpending(team.id);
  const [byPerson, setByPerson] = useState(false);
  const [measure, setMeasure] = useState<SpendingMeasure>("share");
  const [person, setPerson] = useState("all");
  const people = usePeopleSpending(team.id, byPerson || personal);
  const comparisonRef = useRef<HTMLDivElement>(null);

  if (spending.isPending) return <div className="flex flex-col gap-4" aria-label={t("Loading spending")} aria-busy="true">
    <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">{SPENDING_PERIODS.map((item) => <Card key={item} className="p-4"><Skeleton className="mb-3 h-3 w-20" /><Skeleton className="h-6 w-36" /></Card>)}</div>
    <Card className="p-5"><Skeleton className="mb-6 h-8 w-48" /><Skeleton className="h-64 w-full" /></Card>
  </div>;
  if (spending.isError) return <Card><ErrorState message={t("Could not load spending.")} onRetry={() => spending.refetch()} /></Card>;

  const days = spending.data.days;
  const earliest = days.find((day) => day.date <= today)?.date;
  const start = periodStart(anchor, period);
  const end = shiftPeriod(start, period, 1);
  const previousStart = shiftPeriod(start, period, -1);
  const isCurrent = start === periodStart(today, period);
  const label = periodLabel(start, end, period, language);
  const ledgerLabel = t(personal ? "Personal expenses" : "Shared expenses");
  const canComparePeople = !personal || !!people.data?.guests.length || !!people.data?.guests_paid?.length;
  const comparing = canComparePeople && byPerson;
  const model = comparing && people.data ? spendingPeople(people.data, measure, person, {
    guests: t("Guests"), others: t("Everyone else"),
  }) : undefined;
  const chosen = model?.chosen;
  const lines = model?.lines.map((line) => ({
    ...line, total: sumSpending(line.days, start, end, today).total,
  }));
  const multiple = !chosen && lines?.length ? lines.map((line) => ({
    ...line, buckets: periodBuckets(line.days, period, start, today),
  })) : undefined;
  const scope: SpendingScope = {
    teamId: team.id, currency, personal,
    person: chosen ? { ids: chosen.ids, name: chosen.name, measure } : undefined,
  };
  // Never sum participant counts: one receipt can be shared by several people.
  const selectedDays = chosen?.days ?? days;
  const current = sumSpending(selectedDays, start, end, today);
  const previous = sumSpending(selectedDays, previousStart, start, today);
  const currentBuckets = multiple ? [] : periodBuckets(selectedDays, period, start, today);
  const previousBuckets = multiple ? [] : periodBuckets(selectedDays, period, previousStart, today);

  return <section aria-label={ledgerLabel} className="flex min-w-0 flex-col gap-4">
    <p className="px-1 text-[13px] text-muted">{t(personal
      ? "Only your personal receipts. These amounts are visible only to you."
      : "Only shared receipts. Everyone in the team sees the same totals.")}</p>
    <SpendingSummary days={days} today={today} currency={currency} selected={isCurrent ? period : undefined}
      onSelect={(item) => { setPerson("all"); selectPeriod(item); }} />

    {!earliest ? <Card><EmptyState title={t("Nothing spent yet")}
      body={t("Add an expense to start your spending history.")}
      action={<Link to={`/teams/${team.id}/expenses/new`} className="text-sm font-medium underline underline-offset-4">
        {t(personal ? "Add personal expense" : "Add expense")}
      </Link>} /></Card> : <>
      <div ref={comparisonRef} className="scroll-mt-36">
        <Card className="p-3 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-1 min-[360px]:gap-2">
            {canComparePeople ? <Segmented compact label={t("Chart view")} value={comparing ? "people" : "total"}
              options={[
                { value: "total", label: t("Total") },
                { value: "people", label: t(personal ? "You and guests" : "By person") },
              ]} onChange={(value) => setByPerson(value === "people")} />
              : <h3 className="text-sm font-semibold text-body">{t("Period comparison")}</h3>}
            <PeriodPicker compact value={period} onChange={selectPeriod} label={t("Comparison period")} />
          </div>
          {personal && !comparing && people.isError && <p role="alert" className="mb-4 text-xs text-muted">
            {t("Could not load guest shares.")}{" "}
            <button type="button" className="underline underline-offset-4" onClick={() => people.refetch()}>{t("Try again")}</button>
          </p>}
          {model && <PeopleFilters model={model} personal={personal} measure={measure} onPerson={setPerson}
            onMeasure={(next) => {
              const guests = next === "paid" ? people.data?.guests_paid : people.data?.guests;
              if (!guests?.length && person === "guests") setPerson("all");
              setMeasure(next);
            }} />}
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-body first-letter:uppercase">{label}</p>
              <p className="mt-1 text-xs text-muted">{t("Compared with {period}", { period: periodLabel(previousStart, start, period, language) })}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" disabled={start <= periodStart(earliest, period)} aria-label={t("Previous period")} onClick={() => selectPeriod(period, previousStart)}>←</Button>
              <Button variant="secondary" size="sm" disabled={isCurrent} onClick={() => selectPeriod(period)}
                aria-label={t("Current period")} className={isCurrent ? "max-sm:hidden" : undefined}>
                <span className="hidden sm:inline">{t("Current period")}</span>
                <span className="sm:hidden">{t("Now")}</span>
              </Button>
              <Button variant="ghost" size="sm" disabled={isCurrent} aria-label={t("Next period")} onClick={() => selectPeriod(period, end)}>→</Button>
            </div>
          </div>
          {comparing && people.isPending ? <Skeleton className="h-72 w-full" />
            : comparing && people.isError ? <ErrorState message={t("Could not load spending.")} onRetry={() => people.refetch()} />
            : <>
              <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <Money minor={current.total} currency={currency} className="text-2xl font-semibold wrap-anywhere" />
                <SpendingChange current={current.total} previous={previous.total} />
                <span className="text-[12px] text-muted">
                  {chosen?.name ?? ledgerLabel}
                  {(!chosen || chosen.ids.length === 1) && " · " + (language === "ru"
                    ? `${current.expenseCount} ${pluralRu(current.expenseCount, "расход", "расхода", "расходов")}`
                    : t(current.expenseCount === 1 ? "{count} expense" : "{count} expenses", { count: current.expenseCount }))}
                  {isCurrent && ` · ${t("Through {date}", { date: spendingDate(today, language) })}`}
                </span>
              </div>
              {multiple
                ? <TimeSeriesChart key={`${measure}-${period}-${start}`} lines={multiple} period={period} currency={currency}
                    scope={scope} measure={measure} label={t("Spending by person")} onPick={setPerson} />
                : <SpendingComparisonChart key={`${chosen?.id ?? "total"}-${measure}-${period}-${start}`}
                    current={currentBuckets} previous={previousBuckets} period={period} currency={currency}
                    color={chosen?.color} scope={scope} label={chosen ? t("Spending by person") : undefined} />}
              {lines && <PeopleSpending lines={lines} chosen={chosen?.id} onPerson={setPerson} personal={personal}
                currency={currency} total={sumSpending(days, start, end, today).total} />}
              <SpendingCategories scope={scope} start={start} end={end} label={label} />
              <details className="mt-5 border-t border-line pt-3">
                <summary className="cursor-pointer text-[12px] font-medium text-muted hover:text-body">{t("View exact amounts")}</summary>
                <div className="mt-3 overflow-x-auto">
                  {multiple ? <PeopleAmounts lines={multiple} period={period} currency={currency} />
                    : <ComparisonAmounts current={currentBuckets} previous={previousBuckets} period={period} currency={currency} />}
                </div>
              </details>
            </>}
        </Card>
      </div>
      <SpendingHistory key={chosen?.id ?? "total"} days={selectedDays} today={today} currency={currency}
        label={chosen ? `${t(measure === "share" ? "Who it was for" : "Who paid")} · ${chosen.name}` : ledgerLabel}
        onSelect={(nextPeriod, date) => {
          selectPeriod(nextPeriod, date);
          comparisonRef.current?.scrollIntoView({ block: "start" });
        }} />
      <p className="px-1 text-[11px] text-muted">{t("Current totals are through today, compared with the full previous period. Weeks start on Monday.")}{" "}
        {t("Refunds are deducted. Plans and paybacks are excluded.")}</p>
    </>}
  </section>;
}

/** The tiles always show the whole ledger, independent of the person filter. */
function SpendingSummary({ days, today, currency, selected, onSelect }: {
  days: DailySpending[]; today: string; currency: string;
  selected?: SpendingPeriod; onSelect: (period: SpendingPeriod) => void;
}) {
  const { t } = useI18n();
  return <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
    {SPENDING_PERIODS.map((item) => {
      const from = periodStart(today, item);
      const to = shiftPeriod(from, item, 1);
      const before = shiftPeriod(from, item, -1);
      const now = sumSpending(days, from, to, today).total;
      const last = sumSpending(days, before, from, today).total;
      return <button key={item} type="button" aria-pressed={selected === item}
        onClick={() => onSelect(item)}
        className={cx("card grid min-w-0 grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 px-3.5 py-3 text-left hover:bg-surface-2 sm:grid-cols-1 sm:gap-2 sm:p-4",
          selected === item && "border-chart-spending/60", PRESS)}>
        <span className="text-[13px] font-medium text-muted">{t(CURRENT[item])}</span>
        <Money minor={now} currency={currency} className="text-right text-lg font-semibold tracking-tight wrap-anywhere sm:text-left sm:text-2xl" />
        <span className="col-span-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:col-span-1 sm:items-start sm:flex-col">
          <span className="text-xs text-muted">
            <span className="hidden sm:inline">{t(PREVIOUS[item])}</span>
            <span className="sm:hidden">{t("Previously")}</span>
            {" · "}{formatMoney(last, currency)}
          </span>
          <SpendingChange current={now} previous={last} />
        </span>
      </button>;
    })}
  </div>;
}

function ComparisonAmounts({ current, previous, period, currency }: {
  current: SpendingBucket[]; previous: SpendingBucket[]; period: SpendingPeriod; currency: string;
}) {
  const { t, language } = useI18n();
  const count = Math.max(current.length, previous.length);
  return <table className="w-full text-left text-[12px]">
    <caption className="sr-only">{t("Spending comparison chart")}</caption>
    <thead className="text-muted"><tr><th className="py-2 pr-3 font-medium">{t("Selected period")}</th><th className="py-2 pr-3 font-medium">{t("Amount")}</th><th className="py-2 pr-3 font-medium">{t("Previous period")}</th><th className="py-2 font-medium">{t("Amount")}</th></tr></thead>
    <tbody className="divide-y divide-line">{Array.from({ length: count }, (_, i) => {
      const a = current[i], b = previous[i];
      const date = (bucket: typeof a) => bucket ? spendingDate(bucket.start, language, period === "year" ? { day: undefined, month: "short", year: "numeric" } : {}) : "—";
      const amount = (bucket: typeof a) => !bucket ? "—" : bucket.total === null ? t("Not yet") : formatMoney(bucket.total, currency);
      return <tr key={i}><td className="whitespace-nowrap py-2 pr-3">{date(a)}</td><td className="whitespace-nowrap py-2 pr-3 tabular">{amount(a)}</td><td className="whitespace-nowrap py-2 pr-3">{date(b)}</td><td className="whitespace-nowrap py-2 tabular">{amount(b)}</td></tr>;
    })}</tbody>
  </table>;
}

function SpendingHistory({ days, today, currency, label, onSelect }: {
  days: DailySpending[]; today: string; currency: string; label: string; onSelect: SelectPeriod;
}) {
  const { t, language } = useI18n();
  const [historyPeriod, setHistoryPeriod] = useState<SpendingPeriod>("month");
  const [historyEnd, setHistoryEnd] = useState(today);
  const history = historyBuckets(days, historyPeriod, historyEnd, today);
  const earliest = days.reduce((first, day) => day.date < first ? day.date : first, today);
  return <Card className="p-4 sm:p-5">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold text-body">{t("Spending history")} <span className="font-normal text-muted">· {label}</span></h3>
        <p className="mt-1 text-[12px] text-muted">{t("Choose a bar to explore that period.")}</p></div>
      <PeriodPicker value={historyPeriod} onChange={(next) => { setHistoryPeriod(next); setHistoryEnd(today); }} label={t("History grouping")} />
    </div>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <p className="text-[12px] text-muted">{periodLabel(history[0].start, history[0].end, historyPeriod, language)} – {periodLabel(history[history.length - 1].start, history[history.length - 1].end, historyPeriod, language)}</p>
      <div className="flex gap-1">
        <Button variant="ghost" size="sm" disabled={history[0].start <= periodStart(earliest, historyPeriod)} aria-label={t("Older periods")}
          onClick={() => setHistoryEnd(shiftPeriod(historyEnd, historyPeriod, -12))}>←</Button>
        <Button variant="ghost" size="sm" disabled={periodStart(historyEnd, historyPeriod) >= periodStart(today, historyPeriod)} aria-label={t("Newer periods")}
          onClick={() => setHistoryEnd(shiftPeriod(historyEnd, historyPeriod, 12))}>→</Button>
      </div>
    </div>
    <SpendingHistoryChart buckets={history} period={historyPeriod} currency={currency}
      onSelect={(date) => onSelect(historyPeriod, date)} />
    <p className="mt-3 text-[11px] text-muted">{t("Scroll horizontally on smaller screens to see all periods.")}</p>
    <details className="mt-4 border-t border-line pt-3">
      <summary className="cursor-pointer text-[12px] font-medium text-muted">{t("View history totals")}</summary>
      <ul className="mt-3 divide-y divide-line">{history.map((bucket) => <li key={bucket.start}>
        <button type="button" className="flex w-full items-baseline justify-between gap-3 py-2 text-left text-[12px] hover:text-body"
          onClick={() => onSelect(historyPeriod, bucket.start)}>
          <span className="text-muted">{periodLabel(bucket.start, bucket.end, historyPeriod, language)}</span>
          <Money minor={bucket.total ?? 0} currency={currency} className="shrink-0" />
        </button>
      </li>)}</ul>
    </details>
  </Card>;
}
