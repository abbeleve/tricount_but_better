import { useState } from "react";
import { useBudget, useIncomeActions, usePersonalTeam } from "../hooks/queries";
import { todayLocal } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { formatMoney, toMajorString, toMinor } from "../lib/money";
import type { BudgetIncome, BudgetTotals, TeamDetail } from "../lib/types";
import { BudgetChart } from "./BudgetChart";
import { Segmented } from "./Segmented";
import { Button, Card, ErrorState, Field, FormError, Input, Money, MoneyInput, Skeleton, cx } from "./ui";

function Summary({ label, totals, currency }: { label: string; totals: BudgetTotals; currency: string }) {
  const { t } = useI18n();
  return <Card className="min-w-0 p-4">
    <h3 className="text-sm font-medium text-muted">{label}</h3>
    <p className={cx("tabular my-2 break-words text-2xl font-semibold", totals.remaining < 0 && "text-negative")}>
      {formatMoney(totals.remaining, currency)}
    </p>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      <dt className="text-muted">{t("Income")}</dt><dd className="text-right"><Money minor={totals.income} currency={currency} /></dd>
      <dt className="text-muted">{t("Expenses")}</dt><dd className="text-right"><Money minor={totals.spent} currency={currency} /></dd>
    </dl>
  </Card>;
}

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
  const saved = (next: string) => { close(); setMonth(next); };
  if (budget.isPending) return <Card className="p-4"><Skeleton className="h-48 w-full" /></Card>;
  if (budget.isError) return <Card><ErrorState message={t("Could not load the budget.")} onRetry={() => budget.refetch()} /></Card>;

  return <>
    <div className="grid gap-3 sm:grid-cols-2">
      <Summary label={t("Remaining this month")} totals={budget.data.month} currency={ledger.currency} />
      <Summary label={t("Remaining overall")} totals={budget.data.overall} currency={ledger.currency} />
    </div>
    <BudgetChart month={month} budget={budget.data} currency={ledger.currency} />
    <section>
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <h3 className="font-medium text-body">{t("Income this month")}</h3>
        {editing === null && <Button onClick={() => setEditing("new")}>{t("Add income")}</Button>}
      </div>
      <Card className="divide-y divide-line">
        {editing === "new" && <IncomeForm ledger={ledger} actions={actions} month={month} onClose={close} onSaved={saved} />}
        {!budget.data.entries.length && editing === null && <p className="p-4 text-sm text-muted">{t("No income recorded for this month.")}</p>}
        {budget.data.entries.map((entry) => editing === entry.id
          ? <IncomeForm key={entry.id} ledger={ledger} actions={actions} entry={entry} month={month} onClose={close} onSaved={saved} />
          : <div key={entry.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1"><p className="break-words font-medium">{entry.title || t("Income")}</p>
              <time className="text-sm text-muted" dateTime={entry.received_at}>{new Date(`${entry.received_at}T00:00:00`).toLocaleDateString(language, { day: "numeric", month: "long" })}</time>
            </div>
            <Money minor={entry.amount} currency={ledger.currency} />
            <Button variant="ghost" size="sm" disabled={editing !== null} onClick={() => setEditing(entry.id)}>{t("Edit")}</Button>
          </div>)}
      </Card>
    </section>
  </>;
}

export function BudgetTab({ team }: { team: TeamDetail }) {
  const { t } = useI18n();
  const [scope, setScope] = useState<"personal" | "shared">("personal");
  const [month, setMonth] = useState(() => todayLocal().slice(0, 7));
  const personal = usePersonalTeam(team.id, scope === "personal");
  const ledger = scope === "personal" ? personal.data : team;
  return <div className="grid gap-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <Segmented value={scope} onChange={setScope} label={t("Budget")} options={[
        { value: "personal", label: t("My budget") }, { value: "shared", label: t("Team budget") },
      ]} />
      <Field label={t("Month")}>{(id) => <Input id={id} type="month" min="0001-01" max="9999-12" value={month} onChange={(event) => {
        if (event.target.value && event.target.validity.valid) setMonth(event.target.value);
      }} />}</Field>
    </div>
    <p className="px-1 text-sm text-muted">{t(scope === "personal"
      ? "Only you see this budget. It includes your personal expenses and your share of team purchases."
      : "Everyone in the team can see and edit shared income. Only shared purchases are deducted.")}</p>
    {ledger ? <LedgerBudget key={`${ledger.id}:${month}`} ledger={ledger} month={month} setMonth={setMonth} />
      : personal.isError ? <Card><ErrorState message={t("Could not load the budget.")} onRetry={() => personal.refetch()} /></Card>
      : <Card className="p-4"><Skeleton className="h-48 w-full" /></Card>}
  </div>;
}
