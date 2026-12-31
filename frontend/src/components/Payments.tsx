import { useId, useRef } from "react";
import { Link } from "react-router-dom";
import { useRecentPayments, useUndoPayment } from "../hooks/queries";
import { ApiError } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { RecentPayment, TeamDetail } from "../lib/types";
import { Button, Card, FormError, Money } from "./ui";

type PaymentAction = "close" | "undo" | "reset";
const ACTIONS = {
  close: {
    label: "Mark settled", title: "Close this debt?",
    hint: "Confirm only if the money has changed hands. You can undo this in Recent payments for 24 hours.",
  },
  undo: {
    label: "Undo", title: "Undo this payment?",
    hint: "The previous payment amount will be restored and the balance recalculated.",
  },
  reset: {
    label: "Undo payment", title: "Reset this guest payment?",
    hint: "This resets the payment total for this person on this receipt to zero.",
  },
};

/** Reused inside the expense form too. No button should submit the receipt. */
export function PaymentButton({
  action = "close", from, to, amount, currency, receipt, disabled, loading, onConfirm,
}: {
  action?: PaymentAction; from: string; to: string; amount: number; currency: string;
  receipt?: string | null; disabled?: boolean; loading?: boolean; onConfirm: () => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const copy = ACTIONS[action];
  return <>
    <Button type="button" size="sm" variant={action === "close" ? "secondary" : "ghost"}
      className="shrink-0" disabled={disabled} loading={loading}
      aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      {t(copy.label)}
    </Button>
    <dialog ref={dialog} aria-labelledby={id} aria-describedby={id + "-detail"}
      className="fixed inset-0 m-auto w-[min(24rem,calc(100%-2rem))] rounded-card border border-line bg-overlay p-0 text-left text-body shadow-xl backdrop:bg-black/50"
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="p-5">
        <h2 id={id} className="text-lg font-semibold tracking-tight">{t(copy.title)}</h2>
        <div id={id + "-detail"}>
          <div className="my-4 rounded-control bg-surface-2 p-3 wrap-anywhere">
            <p className="text-sm font-medium"><bdi>{from}</bdi> → <bdi>{to}</bdi></p>
            {receipt && <p className="mt-0.5 text-[13px] text-muted">{t("Guest payment")} · {receipt}</p>}
            <Money minor={amount} currency={currency} className="mt-1 block text-2xl font-semibold" />
          </div>
          <p className="text-sm text-muted">{t(copy.hint)}</p>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>
            {t(action === "close" ? "Cancel" : "Back")}
          </Button>
          <Button type="button" disabled={disabled || loading} onClick={() => {
            dialog.current?.close();
            onConfirm();
          }}>{t("Confirm")}</Button>
        </div>
      </div>
    </dialog>
  </>;
}

export function PaymentError({ error }: { error: Error | null }) {
  if (!error) return null;
  return <FormError message={error instanceof ApiError && [404, 409, 422].includes(error.status)
    ? "This payment is no longer available. Check the updated balance."
    : "Could not update the payment. Try again."} />;
}

export function UndoButton({ payment, currency, disabled, loading, onUndo }: {
  payment: RecentPayment; currency: string; disabled: boolean; loading: boolean; onUndo: () => void;
}) {
  return <PaymentButton action="undo" from={payment.from_name} to={payment.to_name}
    amount={payment.amount} currency={currency} receipt={payment.expense_title}
    disabled={disabled} loading={loading} onConfirm={onUndo} />;
}

export function RecentPayments({ team }: { team: TeamDetail }) {
  const { t, language } = useI18n();
  const recent = useRecentPayments(team.id);
  const undo = useUndoPayment(team.id);
  if (!recent.data?.length && !recent.isError && !undo.isError) return null;
  const localTime = new Intl.DateTimeFormat(language, {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  return <Card className="p-4 sm:p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-sm font-semibold text-body">{t("Recent payments")}</h2>
      <span className="text-xs text-muted">{t("Last 24 hours")}</span>
    </div>
    {recent.isError && <p role="alert" className="mt-3 text-sm text-muted">
      {t("Could not load recent payments.")}{" "}
      <button type="button" onClick={() => recent.refetch()} className="underline">{t("Try again")}</button>
    </p>}
    <PaymentError error={undo.error} />
    <ul className="mt-1 divide-y divide-line" aria-live="polite">
      {recent.data?.map((row) => <li key={row.id}
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 last:pb-0">
        <div className="min-w-0 flex-1 basis-36 wrap-anywhere">
          <p className="text-sm font-medium"><bdi>{row.from_name}</bdi> → <bdi>{row.to_name}</bdi></p>
          {row.expense_id && <Link to={`/teams/${team.id}/expenses/${row.expense_id}`}
            className="mt-0.5 block text-xs text-muted underline-offset-2 hover:underline">
            {t("Guest payment")} · {row.expense_title}
          </Link>}
          <time className="mt-0.5 block text-xs text-muted" dateTime={row.undo_until}>
            {t("Undo until {date}", { date: localTime.format(new Date(row.undo_until)) })}
          </time>
        </div>
        <div className="flex max-w-full grow flex-wrap items-center justify-between gap-2 sm:grow-0">
          <Money minor={row.amount} currency={team.currency} className="text-sm font-medium wrap-anywhere" />
          <UndoButton payment={row} currency={team.currency} disabled={undo.isPending}
            loading={undo.isPending && undo.variables.id === row.id} onUndo={() => undo.mutate(row)} />
        </div>
      </li>)}
    </ul>
  </Card>;
}
