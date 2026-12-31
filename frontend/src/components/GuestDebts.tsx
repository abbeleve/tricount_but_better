import { Link } from "react-router-dom";
import { useBalances, useGuestPayment } from "../hooks/queries";
import { useAuth } from "../hooks/useAuth";
import { guestTransfer } from "../lib/expense-guests";
import { useI18n } from "../lib/i18n";
import { spendingDate } from "../lib/spending-format";
import type { TeamDetail } from "../lib/types";
import { PaymentButton, PaymentError } from "./Payments";
import { Card, Money, cx } from "./ui";

/** Identical direction and amount in the live split and the saved list. */
export function GuestBalance({ name, amount, paid, mine, currency, preview = false, member, guestPayer }: {
  name: string;
  amount: number;
  paid: number;
  mine: boolean;
  currency: string;
  preview?: boolean;
  member?: boolean;
  guestPayer?: string | null;
}) {
  const { t } = useI18n();
  const remaining = amount - paid;
  const status = remaining === 0
    ? t(paid ? "Settled" : "Nothing owed")
    : guestPayer
      ? t(remaining > 0 ? "To {name}" : "From {name}", { name: guestPayer })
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
      <span className={preview ? "text-body" : undefined}>{name}</span>{!member && ` · ${t("guest")}`}
    </span>
    {showShare && <Money minor={amount} currency={currency} />}
    <span className={cx("max-w-full wrap-anywhere text-[12px]", showShare && "w-full")}>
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
  if (!data?.guest_debts.length && !payment.isError) return null;

  return <Card className="p-4 sm:p-5">
    <h2 className="text-sm font-semibold text-body">{t("Guest payments")}</h2>
    <p className="mt-1 mb-3 text-[13px] text-muted">
      {t(team.is_personal
        ? "Only you see these payments."
        : "Payments involving guests are settled directly, separately from team balances.")}
    </p>
    <PaymentError error={payment.error} />
    <ul className="flex flex-col divide-y divide-line">
      {data?.guest_debts.map((debt) => {
        const consumer = "guest_name" in debt ? debt.guest_name : debt.user_name;
        const payer = debt.payer_id ? debt.payer_name : `${debt.payer_name} (${t("guest")})`;
        const transfer = guestTransfer(consumer, payer, debt.outstanding);
        const iPaid = debt.payer_id === user?.id;
        const myShare = "user_id" in debt && debt.user_id === user?.id;
        const fromMe = debt.outstanding > 0 ? myShare : iPaid;
        const toMe = debt.outstanding > 0 ? iPaid : myShare;
        return <li key={`${debt.id}-${debt.guest_paid}`} className="flex items-center justify-between gap-2 py-3 last:pb-0">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium wrap-anywhere text-body">
              {toMe ? t("{name} → you", { name: transfer.from })
                : `${fromMe ? t("You") : transfer.from} → ${transfer.to}`}
            </p>
            <Link to={`/teams/${team.id}/expenses/${debt.expense_id}`}
              className="block truncate text-[12px] text-muted underline-offset-2 hover:underline">
              {spendingDate(debt.spent_at, language, { year: "numeric" })} · {debt.title}
            </Link>
            <Money minor={Math.abs(debt.outstanding)} currency={team.currency} className="mt-1 block text-[15px] font-medium wrap-anywhere" />
          </div>
          <PaymentButton {...transfer}
            currency={team.currency} receipt={debt.title} disabled={payment.isPending}
            loading={payment.isPending && payment.variables.shareId === debt.id}
            onConfirm={() => payment.mutate({
              expenseId: debt.expense_id, shareId: debt.id, previous: debt.guest_paid,
              paid: debt.guest_paid + debt.outstanding,
            })} />
        </li>;
      })}
    </ul>
  </Card>;
}
