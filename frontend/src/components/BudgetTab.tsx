import { useState } from "react";
import { useBudget, useIncomeActions, usePersonalTeam } from "../hooks/queries";
import { todayLocal } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { formatMoney, toMajorString, toMinor } from "../lib/money";
import type { BudgetIncome, TeamDetail } from "../lib/types";
import { BudgetChart } from "./BudgetChart";
import { BudgetSummary } from "./BudgetSummary";
import { BudgetCharts } from "./BudgetCharts";
import { Button, Card, ErrorState, Field, FormError, Input, Money, MoneyInput, Skeleton, cx } from "./ui";

function IncomeForm({ ledger, entry, month, actions, onClose, onSaved }: {
  ledger: TeamDetail; entry?: BudgetIncome; month: string; onClose: () => void; onSaved: (month: string) => void;
  actions: ReturnType<typeof useIncomeActions>;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(entry?.title ?? "");
  const [amount, setAmount] = useState(entry ? toMajorString(entry.amount, ledger.currency) : "");
  const [date, setDate] = useState(() => {
    const today = todayLocal();
    return entry?.received_at ?? (today.startsWith(month) ? today : `${month}-01`);
  });
  const { save, remove } = actions;
  const minor = toMinor(amount, ledger.currency);
  const valid = minor !== null && Number.isSafeInteger(minor) && minor > 0;
  const busy = save.isPending || remove.isPending;

  return <form className="grid gap-3 p-4" onSubmit={(event) => {
    event.preventDefault();
    if (!valid || busy) return;
    save.mutate({ id: entry?.id, title, amount: minor, received_at: date }, {
      onSuccess: (saved) => onSaved(saved.received_at.slice(0, 7)),
    });
  }}>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={`${t("Amount")} · ${ledger.currency}`} error={amount && !valid ? t("Enter a positive amount.") : undefined}>
        {(id) => <MoneyInput id={id} required value={amount} onChange={(event) => setAmount(event.target.value)} />}
      </Field>
      <Field label={t("Date")}>{(id) => <Input id={id} type="date" required value={date} min="0001-01-01" max="9999-12-31" onChange={(event) => setDate(event.target.value)} />}</Field>
    </div>
    <Field label={t("Income source (optional)")}>{(id) => <Input id={id} maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} />}</Field>
    <FormError message={save.isError || remove.isError ? t("Could not update income. Please try again.") : null} />
    <div className="flex flex-wrap gap-2">
      <Button type="submit" loading={save.isPending} disabled={!valid || !date || busy}>{t("Save")}</Button>
      <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
      {entry && <Button type="button" variant="danger" disabled={busy} loading={remove.isPending} onClick={() => {
        if (window.confirm(t("Delete this income entry?"))) remove.mutate(entry.id, { onSuccess: onClose });
      }}>{t("Delete")}</Button>}
    </div>
  </form>;
}

function LedgerBudget({ ledger, month, setMonth }: { ledger: TeamDetail; month: string; setMonth: (month: string) => void }) {
  const { t, language } = useI18n();
  const budget = useBudget(ledger, month);
  const actions = useIncomeActions(ledger);
  const [editing, setEditing] = useState<string | null>(null);
  const close = () => { setEditing(null); actions.save.reset(); actions.remove.reset(); };
  const changeMonth = (next: string) => { close(); setMonth(next); };
  const monthData = budget.isSuccess && !budget.isPlaceholderData ? budget.data : undefined;

  return <>
    {budget.data ? <BudgetSummary totals={budget.data.overall} currency={ledger.currency}
      ledgerId={ledger.id} fresh={!!monthData && !budget.isFetching} />
      : budget.isPending && <Card className="p-4"><Skeleton className="h-56 w-full" /></Card>}
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-body">{t("Monthly net change")}</h3>
        <div className="min-w-0">
          <Input aria-label={t("Month")} type="month" min="0001-01" max="9999-12" value={month} onChange={(event) => {
            if (event.target.value && event.target.validity.valid) changeMonth(event.target.value);
          }} />
        </div>
      </div>
      {budget.isError ? <ErrorState message={t("Could not load the budget.")} onRetry={() => budget.refetch()} />
        : monthData ? <>
          <p className={cx("tabular my-2 break-words text-2xl font-semibold", monthData.month.remaining < 0 && "text-negative")}>
            {formatMoney(monthData.month.remaining, ledger.currency, { signed: true })}
          </p>
          <div className="flex flex-wrap gap-x-6 text-sm text-muted">
            <span>{t("Income")} <Money minor={monthData.month.income} currency={ledger.currency} /></span>
            <span>{t("Expenses")} <Money minor={monthData.month.spent} currency={ledger.currency} /></span>
          </div>
          <p className="mt-2 text-xs text-muted">{t("This month’s income minus its expenses. Previous months are not carried over.")}</p>
          <h3 className="mt-5 text-sm font-semibold text-body">{t("Income and expenses by day")}</h3>
          <BudgetChart key={month} month={month} budget={monthData} currency={ledger.currency} />
        </>
        : <Skeleton className="mt-4 h-48 w-full" />}
    </Card>
    {monthData && <section>
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h3 className="font-medium text-body">{t("Income this month")}</h3>
        {editing === null && <Button onClick={() => setEditing("new")}>{t("Add income")}</Button>}
      </div>
      <Card className="divide-y divide-line">
        {editing === "new" && <IncomeForm ledger={ledger} actions={actions} month={month} onClose={close} onSaved={changeMonth} />}
        {!monthData.entries.length && editing === null && <p className="p-4 text-sm text-muted">{t("No income recorded for this month.")}</p>}
        {monthData.entries.map((entry) => editing === entry.id
          ? <IncomeForm key={entry.id} ledger={ledger} actions={actions} entry={entry} month={month} onClose={close} onSaved={changeMonth} />
          : <div key={entry.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1"><p className="break-words font-medium">{entry.title || t("Income")}</p>
              <time className="text-sm text-muted" dateTime={entry.received_at}>{new Date(`${entry.received_at}T00:00:00`).toLocaleDateString(language, { day: "numeric", month: "long" })}</time>
            </div>
            <Money minor={entry.amount} currency={ledger.currency} />
            <Button variant="ghost" size="sm" disabled={editing !== null} onClick={() => setEditing(entry.id)}>{t("Edit")}</Button>
          </div>)}
      </Card>
    </section>}
    {monthData && <BudgetCharts key={month} history={monthData.history} month={month} currency={ledger.currency} />}
  </>;
}

export function BudgetTab({ team }: { team: TeamDetail }) {
  const { t } = useI18n();
  const [month, setMonth] = useState(() => todayLocal().slice(0, 7));
  const personal = usePersonalTeam(team.id, true);
  const ledger = personal.data;
  return <div className="grid gap-4">
    <div className="px-1">
      <h2 className="text-base font-semibold">{t("My budget")}</h2>
      <p className="mt-1 text-sm text-muted">{t("Only you see this budget. It includes your personal expenses and your share of team purchases.")}</p>
    </div>
    {ledger ? <LedgerBudget key={ledger.id} ledger={ledger} month={month} setMonth={setMonth} />
      : personal.isError ? <Card><ErrorState message={t("Could not load the budget.")} onRetry={() => personal.refetch()} /></Card>
      : <Card className="p-4"><Skeleton className="h-48 w-full" /></Card>}
  </div>;
}
