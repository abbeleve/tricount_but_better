import { useState } from "react";
import { Link } from "react-router-dom";
import { SharedExpenseRow } from "./ExpenseReactions";
import { GuestBalance, GuestDebts } from "./GuestDebts";
import { RecentPayments } from "./Payments";
import { useExpenseTaps } from "../hooks/useExpenseTaps";
import { Card, Chip, EmptyState, ErrorState, Input, Money, ROW_PRESS, Skeleton, cx } from "./ui";
import { useCategories, useExpenses, usePlans, useShops } from "../hooks/queries";
import { useAuth } from "../hooks/useAuth";
import { draftPath, listDrafts, removeDraft, type ListedDraft } from "../lib/drafts";
import { useI18n } from "../lib/i18n";
import type { Expense, TeamDetail } from "../lib/types";

function formatDate(iso: string, language: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(language === "ru" ? "ru-RU" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Expenses started on this device but not added yet -- most often a scanned
 * receipt left halfway through checking. Tapping one carries on with it.
 */
function Drafts({ team }: { team: TeamDetail }) {
  const { t, language } = useI18n();
  const { user } = useAuth();
  const [drafts, setDrafts] = useState<ListedDraft[]>(() => (user ? listDrafts(user.id, team.id) : []));
  if (drafts.length === 0) return null;

  const when = (iso: string) =>
    new Date(iso).toLocaleString(language === "ru" ? "ru-RU" : "en-US", {
      day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    });
  const discard = (draft: ListedDraft) => {
    removeDraft(draft.key);
    setDrafts((list) => list.filter((d) => d.key !== draft.key));
  };

  return (
    <section>
      <div className="mb-2 px-1">
        <h3 className="text-sm font-medium text-body">{t("Drafts")}</h3>
        <p className="text-[12px] text-muted">{t("Not added yet, so not in balances. Kept on this device only.")}</p>
      </div>
      <Card className="divide-y divide-line overflow-hidden">
        {drafts.map((draft) => (
          <div key={draft.key} className="flex items-stretch">
            <Link
              to={draftPath(team.id, draft.slot)}
              className={cx("block min-w-0 flex-1 px-4 py-3.5 hover:bg-surface-2", ROW_PRESS)}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-medium text-body">
                  {draft.summary.title || t("Untitled expense")}
                </span>
                <Money minor={draft.summary.total} currency={draft.summary.currency} className="shrink-0 font-medium" />
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                <Chip>{t("draft")}</Chip>
                <span>
                  {t(draft.summary.lines === 1 ? "{count} line" : "{count} lines", { count: draft.summary.lines })}
                  {" · "}
                  {when(draft.savedAt)}
                </span>
              </p>
            </Link>
            <button
              type="button"
              onClick={() => discard(draft)}
              aria-label={t("Delete draft")}
              className="grid w-12 shrink-0 place-items-center text-subtle transition-colors hover:bg-surface-2 hover:text-body active:bg-surface-2"
            >
              <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
              </svg>
            </button>
          </div>
        ))}
      </Card>
    </section>
  );
}

/** Groups by day so a busy week reads as a timeline rather than a flat list. */
function groupByDate(expenses: Expense[]): [string, Expense[]][] {
  const groups = new Map<string, Expense[]>();
  for (const expense of expenses) {
    const bucket = groups.get(expense.spent_at) ?? [];
    bucket.push(expense);
    groups.set(expense.spent_at, bucket);
  }
  return [...groups.entries()];
}

export function ExpensesTab({ team }: { team: TeamDetail }) {
  const { t, language } = useI18n();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const expenses = useExpenses(team.id, search);
  const taps = useExpenseTaps(team.is_personal ? undefined : user?.id);
  const plans = usePlans(team.id);
  const categories = useCategories(team.id);
  const shops = useShops(team.id);

  const nameOf = (id: string | null) =>
    team.members.find((m) => m.user_id === id)?.display_name ?? t("Someone");
  const emojiOf = (id: string | null) =>
    id ? (categories.data?.find((c) => c.id === id)?.emoji ?? "") : "";
  const shopOf = (id: string | null) =>
    id ? (shops.data?.find((shop) => shop.id === id)?.name ?? null) : null;

  const rows = expenses.data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Drafts team={team} />
      {team.is_personal && <>
        <GuestDebts team={team} />
        <RecentPayments team={team} />
      </>}
      <section>
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <div>
            <h3 className="text-sm font-medium text-body">{t("Upcoming purchases")}</h3>
            <p className="text-[12px] text-muted">{t("Shopping lists stay out of balances until purchased.")}</p>
          </div>
          <Link to={`/teams/${team.id}/plans/new`}
            className="shrink-0 rounded-button border border-line-strong px-3 py-2 text-[13px] font-medium text-body hover:bg-surface-2">
            {t("New plan")}
          </Link>
        </div>
        {plans.isPending && <Card className="h-18 p-4"><Skeleton className="h-4 w-40" /></Card>}
        {plans.isError && <Card><ErrorState message={t("Could not load plans.")} onRetry={() => plans.refetch()} /></Card>}
        {plans.data && plans.data.length === 0 && (
          <Card className="hatch px-4 py-5 text-sm text-muted">{t("Nothing planned yet. Add a shopping list when you know what to buy.")}</Card>
        )}
        {plans.data && plans.data.length > 0 && (
          <Card className="divide-y divide-line overflow-hidden">
            {plans.data.map((plan) => (
              <Link key={plan.id} to={`/teams/${team.id}/plans/${plan.id}`}
                className={cx("block px-4 py-3.5 hover:bg-surface-2", ROW_PRESS)}>
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate font-medium text-body">{plan.title}</span>
                  <Chip>{t("planned")}</Chip>
                </div>
                <p className="mt-1 truncate text-[13px] text-muted">
                  {plan.items.map((item) => item.name).join(" · ")}
                </p>
              </Link>
            ))}
          </Card>
        )}
      </section>
      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t("Search expenses")}
        aria-label={t("Search expenses")}
        enterKeyHint="search"
        // Results filter as you type, so the return key only needs to put the keyboard away.
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />

      {expenses.isPending && (
        <Card className="divide-y divide-line">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between gap-4 p-4">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </Card>
      )}

      {expenses.isError && <Card><ErrorState message={t("Could not load expenses.")} onRetry={() => expenses.refetch()} /></Card>}

      {expenses.data && rows.length === 0 && (
        <Card>
          <EmptyState
            title={t(search ? "Nothing matched" : "No expenses yet")}
            body={
              search
                ? t("Try a different word, or clear the search.")
                : t("Add the first one. Type the lines or photograph a receipt.")
            }
          />
        </Card>
      )}

      {rows.length > 0 &&
        groupByDate(rows).map(([date, group]) => (
          <section key={date}>
            <h3 className="mb-2 px-1 text-[12px] font-medium text-subtle">{formatDate(date, language)}</h3>
            <Card className="divide-y divide-line overflow-hidden">
              {group.map((expense) => {
                const mine = expense.shares.find((s) => "user_id" in s && s.user_id === user?.id);
                const myShare = mine?.amount ?? 0;
                const guests = expense.shares.filter((s) => "guest_name" in s);
                const guestPayer = expense.payer_guest_name;
                const iPaid = expense.payer_id === user?.id;
                const emoji = emojiOf(expense.category_id);
                const to = `/teams/${team.id}/expenses/${expense.id}`;
                // Independent lines leave more room for the title on narrow phones.
                const content = (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate font-medium text-body">
                        {emoji && <span className="mr-1.5">{emoji}</span>}
                        {expense.title}
                      </p>
                      <Money
                        minor={expense.total}
                        currency={expense.currency}
                        className="shrink-0 font-medium"
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                        <span className="truncate">
                          {guestPayer ? t("{name} paid", { name: `${guestPayer} (${t("guest")})` })
                            : iPaid ? t("You paid") : t("{name} paid", { name: nameOf(expense.payer_id) })}
                          {shopOf(expense.shop_id) && ` · ${t("at {shop}", { shop: shopOf(expense.shop_id)! })}`}
                        </span>
                        {expense.split_mode === "items" && (
                          <Chip>{t("{count} items", { count: expense.items.length })}</Chip>
                        )}
                        {expense.source === "receipt" && <Chip>{t("scanned")}</Chip>}
                      </p>
                      {(!team.is_personal || guests.length > 0 || guestPayer) && <p className="shrink-0 text-right text-[12px] text-muted">
                        {myShare === 0 && !guests.length ? (
                          t("you are not on this one")
                        ) : (
                          <>
                            {t("your share")}{" "}
                            <Money minor={myShare} currency={expense.currency} className="text-[12px]" />
                          </>
                        )}
                      </p>}
                    </div>
                    {guestPayer && mine && <GuestBalance member name={t("You")} guestPayer={guestPayer}
                      paid={mine.guest_paid} mine={false} amount={myShare} currency={expense.currency} />}
                    {guests.filter((guest) => guest.guest_name !== guestPayer).map((guest) => (
                      <GuestBalance key={guest.id} name={guest.guest_name} amount={guest.amount}
                        paid={guest.guest_paid} mine={iPaid} guestPayer={guestPayer} currency={expense.currency} />
                    ))}
                  </>
                );
                return team.is_personal ? (
                  <Link key={expense.id} to={to} className={cx("block select-none px-4 py-3.5 hover:bg-surface-2", ROW_PRESS)}>
                    {content}
                  </Link>
                ) : (
                  <SharedExpenseRow key={expense.id} to={to} expense={expense} taps={taps}>
                    {content}
                  </SharedExpenseRow>
                );
              })}
            </Card>
          </section>
        ))}
    </div>
  );
}
