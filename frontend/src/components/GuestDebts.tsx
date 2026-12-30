import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useBalances, useGuestPayment } from "../hooks/queries";
import { useAuth } from "../hooks/useAuth";
import { useI18n } from "../lib/i18n";
import { spendingDate } from "../lib/spending-format";
import type { GuestDebt, TeamDetail } from "../lib/types";
import { Button, Card, FormError, Money, cx } from "./ui";

/** Identical direction and amount in the live split and the saved list. */
export function GuestBalance({ name, amount, paid, mine, currency, preview = false }: {
  name: string;
  amount: number;
  paid: number;
  mine: boolean;
  currency: string;
  preview?: boolean;
}) {
  const { t } = useI18n();
  const remaining = amount - paid;
  const status = remaining === 0
    ? t(paid ? "Settled" : "Nothing owed")
    : remaining > 0
      ? t(mine ? "Owes you" : "Owes the payer")
      : t(mine ? "You owe the guest" : "The payer owes the guest");
  // Normally the amount due is the guest's entire share. Only show both
  // numbers when they differ, e.g. after a refund or a correction.
  const showShare = preview && (paid !== 0 || amount < 0);
  return <div className={cx(
    "flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-muted",
    preview ? "text-[13px]" : "mt-1 text-[12px]",
  )}>
    <span className="min-w-0 max-w-full truncate">
      <span className={preview ? "text-body" : undefined}>{name}</span> · {t("guest")}
    </span>
    {showShare && <Money minor={amount} currency={currency} />}
    <span className={cx("text-[12px]", showShare && "w-full")}>
      {status}{remaining !== 0 && <>{" "}<Money minor={Math.abs(remaining)} currency={currency}
        className={preview && !showShare ? "text-[13px]" : undefined} /></>}
    </span>
  </div>;
}

/** Separate from team transfers, including on private receipts. The server
 * supplies all open debts even if their expenses are beyond the first page. */
export function GuestDebts({ team }: { team: TeamDetail }) {
  const { t, language } = useI18n();
  const { user } = useAuth();
  const { data } = useBalances(team.id);
  const payment = useGuestPayment(team.id);
  const [last, setLast] = useState<GuestDebt | null>(null);

  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setLast(null), 8000);
    return () => clearTimeout(timer);
  }, [last]);

  if (!data?.guest_debts.length && !last && !payment.isError) return null;

  function mark(debt: GuestDebt, settled: boolean) {
    // A previous payment can be non-zero after a correction to the receipt.
    const paid = debt.guest_paid + (settled ? debt.outstanding : 0);
    payment.mutate({ expenseId: debt.expense_id, shareId: debt.id, paid }, {
      onSuccess: () => setLast(settled ? debt : null),
    });
  }

  return <Card className="p-4 sm:p-5">
    <h2 className="text-sm font-semibold text-body">{t("Guest payments")}</h2>
    <p className="mt-1 mb-3 text-[13px] text-muted">
      {t(team.is_personal
        ? "Only you see these payments."
        : "Guests settle directly with whoever paid. Team balances stay unchanged.")}
    </p>
    {last && <div role="status" className="mb-2 flex items-center justify-between gap-2 rounded-control bg-surface-2 py-1.5 pr-1.5 pl-3">
      <span className="min-w-0 truncate text-[13px] text-body">{t("Settled with {name}", { name: last.guest_name })}</span>
      <Button type="button" size="sm" variant="ghost" disabled={payment.isPending} onClick={() => mark(last, false)}>
        {t("Undo")}
      </Button>
    </div>}
    {payment.isError && <FormError message={t("Could not update the guest payment. Try again.")} />}
    <ul className="flex flex-col divide-y divide-line">
      {data?.guest_debts.map((debt) => {
        const mine = debt.payer_id === user?.id;
        const incoming = debt.outstanding > 0;
        const payer = mine ? t("You") : debt.payer_name;
        return <li key={debt.id} className="flex items-center justify-between gap-2 py-3 last:pb-0">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium wrap-anywhere text-body">
              {incoming && mine ? t("{name} → you", { name: debt.guest_name })
                : incoming ? `${debt.guest_name} → ${payer}` : `${payer} → ${debt.guest_name}`}
            </p>
            <Link to={`/teams/${team.id}/expenses/${debt.expense_id}`}
              className="block truncate text-[12px] text-muted underline-offset-2 hover:underline">
              {spendingDate(debt.spent_at, language, { year: "numeric" })} · {debt.title}
            </Link>
            <Money minor={Math.abs(debt.outstanding)} currency={team.currency} className="mt-1 block text-[15px] font-medium" />
          </div>
          <Button type="button" variant="secondary" size="sm" disabled={payment.isPending}
            loading={payment.isPending && payment.variables.shareId === debt.id}
            onClick={() => mark(debt, true)}>
            {t("Mark settled")}
          </Button>
        </li>;
      })}
    </ul>
  </Card>;
}
