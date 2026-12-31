import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AppShell, PageTitle } from "../components/Layout";
import { ReceiptScanner } from "../components/ReceiptScanner";
import { CategoryPicker } from "../components/CategoryPicker";
import { GuestBalance } from "../components/GuestDebts";
import { PaymentButton, PaymentError, UndoButton } from "../components/Payments";
import { GuestEditor } from "../components/GuestEditor";
import { LevelTree } from "../components/LevelTree";
import { BasketComparison, PriceVerdict } from "../components/PriceViz";
import { PriceReview } from "../components/PriceReview";
import { ProductLinker, TagIcon } from "../components/ProductLinker";
import { CameraIcon, ScanPanel } from "../components/ScanButton";
import { ShopMatchCard, ShopPicker } from "../components/ShopPicker";
import {
  Button,
  Card,
  ErrorState,
  Field,
  FormError,
  Input,
  Money,
  MoneyInput,
  Select,
  Skeleton,
  Textarea,
  cx,
} from "../components/ui";
import {
  useDeleteExpense,
  useExpense,
  useGuestPayment,
  usePlan,
  useProducts,
  useRecentPayments,
  useReviewPrices,
  useServerConfig,
  useShops,
  useTeam,
  useTeamInvalidation,
  useUndoPayment,
} from "../hooks/queries";
import { useAuth } from "../hooks/useAuth";
import { useScanFlow } from "../hooks/useScanFlow";
import { ApiError, api } from "../lib/api";
import { todayLocal } from "../lib/dates";
import { draftKey, readDraft, removeDraft, writeDraft, type DraftSlot } from "../lib/drafts";
import {
  directShares, guestKey, guestTransfer, includeGuest, payerInput, payerKey, receiptGuests,
  removeGuest, shareInput, shareKey,
} from "../lib/expense-guests";
import { formatMoney, previewEqualSplit, toMajorString, toMinor } from "../lib/money";
import { shredReceipt } from "../lib/shredder";
import { expensesPath } from "../lib/personal";
import { useI18n } from "../lib/i18n";
import { basketElsewhere, initialAnswers, paidPerUnit, receiptVsUsual } from "../lib/prices";
import type {
  Expense, Member, ParsedReceiptItem, PriceAnswer, Product, ProductLevels, ProductMatch,
  ReceiptScan, ShopMatch,
} from "../lib/types";

interface ItemDraft {
  key: string;
  name: string;
  amount: string;
  categoryId?: string;
  /** Member ids and receipt-local guest keys, in split order. */
  userIds: string[];
  weights?: Record<string, string>;
  quantity?: string;
  unitPrice?: number;
  /* Price tracking; only sent along when the expense has a shop. */
  productId?: string;
  productName?: string;
  productMatch?: ProductMatch | null;
  /** As the model read the line; a new product keeps them for matching. */
  levels?: ProductLevels;
  track?: boolean;
  onSale?: boolean;
  regularUnitPrice?: number;
}

let counter = 0;
const nextKey = () => `draft-${counter++}`;

/** The form as kept on the device until the expense is added. */
interface FormDraft {
  title: string;
  note: string;
  payerId: string;
  spentAt: string;
  spentAtTouched: boolean;
  categoryId: string;
  shopId: string;
  shopNotice: { match: ShopMatch; merchant: string | null } | null;
  guests?: string[];
  /** Older drafts used payerOnly to remember the one member splitting with guests. */
  payerOnly?: boolean;
  splitMember?: string | null;
  excludePayer?: boolean;
  items: Omit<ItemDraft, "key">[];
}

/* ------------------------------------------------------ participant picker */

function receiptPeople(members: Member[], guests: string[]) {
  return [
    ...members.map((m) => ({ id: m.user_id, name: m.display_name, guest: false })),
    ...guests.map((name) => ({ id: guestKey(name), name, guest: true })),
  ];
}

/**
 * Toggling who is in on something. Names rather than avatars alone: at three
 * people an initial is ambiguous, and this is the control that decides who pays.
 */
function PeoplePicker({
  members,
  guests,
  selected,
  onToggle,
  size = "md",
}: {
  members: Member[];
  guests: string[];
  selected: string[];
  onToggle: (userId: string) => void;
  size?: "sm" | "md";
}) {
  const { t } = useI18n();
  const people = receiptPeople(members, guests);
  return (
    <div className="flex flex-wrap gap-1.5 pointer-coarse:gap-2">
      {people.map(({ id, name, guest }) => {
        const on = selected.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(id)}
            className={cx(
              // Thumb-sized on a touch screen: this is the control that decides who pays.
              "inline-flex max-w-full items-center gap-1 rounded-full border",
              "transition duration-150 ease-out active:scale-[0.95] active:duration-0",
              size === "sm"
                ? "h-7 px-2.5 text-[12px] pointer-coarse:h-9 pointer-coarse:px-3.5 pointer-coarse:text-sm"
                : "h-8 px-3 text-[13px] pointer-coarse:h-10 pointer-coarse:px-4 pointer-coarse:text-sm",
              on
                ? "border-ink bg-ink font-medium text-ink-text"
                : "border-line bg-surface text-muted hover:border-line-strong hover:text-body",
            )}
          >
            <span className="truncate">{name}</span>
            {guest && <span className="shrink-0 text-[11px] opacity-80">· {t("guest")}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------- page */

export default function ExpenseForm() {
  const { teamId = "", expenseId } = useParams();
  const [params] = useSearchParams();
  const planId = expenseId ? null : params.get("planId");
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t, language } = useI18n();
  const team = useTeam(teamId);
  const config = useServerConfig();
  const existing = useExpense(teamId, expenseId);
  const planned = usePlan(teamId, planId);
  const invalidate = useTeamInvalidation(teamId);
  const remove = useDeleteExpense(teamId);
  const payment = useGuestPayment(teamId);
  const undo = useUndoPayment(teamId);
  const changingPayment = payment.isPending || undo.isPending;
  const shops = useShops(teamId);
  const reviewPrices = useReviewPrices(teamId);

  const editing = Boolean(expenseId);
  const personal = team.data?.is_personal ?? false;
  const listPath = team.data ? expensesPath(team.data) : `/teams/${teamId}?tab=expenses`;
  const members = team.data?.members ?? [];
  const currency = team.data?.currency ?? "RUB";

  const [loaded, setLoaded] = useState(false);
  const [planLoaded, setPlanLoaded] = useState(false);
  const scan = useScanFlow();

  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [payerId, setPayerId] = useState("");
  const [spentAt, setSpentAt] = useState(todayLocal());
  const [categoryId, setCategoryId] = useState("");
  const [shopId, setShopId] = useState("");
  /** What the last scan said about the shop, until it is acknowledged. */
  const [shopNotice, setShopNotice] = useState<{ match: ShopMatch; merchant: string | null } | null>(null);
  /** After saving: prices that differ from the shop's saved ones, awaiting answers. */
  const [review, setReview] = useState<PriceAnswer[] | null>(null);
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [guests, setGuests] = useState<string[]>([]);
  const [addingGuest, setAddingGuest] = useState<"guest" | "payer" | null>(null);
  const [splitMember, setSplitMember] = useState<string | null>(null);
  const [excludePayer, setExcludePayer] = useState(false);
  const payingGuest = payerInput(payerId).payer_guest_name;
  const savedDirect = existing.data ? directShares(existing.data) : [];
  const samePayer = existing.data && payerId === payerKey(existing.data);
  const recent = useRecentPayments(teamId, Boolean(expenseId && savedDirect.length));
  const nameOf = (id: string | null) => members.find((m) => m.user_id === id)?.display_name ?? t("Someone");
  const savedPayerName = existing.data?.payer_guest_name
    ? `${existing.data.payer_guest_name} (${t("guest")})`
    : nameOf(existing.data?.payer_id ?? null);
  const picking = !personal || guests.length > 0;
  // Changing who handed over the money never changes the selected people.
  const payerOnlyPays = items.length ? !items.some((item) => item.userIds.includes(payerId)) : excludePayer;
  const defaults = [
    ...(splitMember ? [splitMember] : members.map((member) => member.user_id)),
    ...guests.map(guestKey).filter((key) => key !== payerId || !payerOnlyPays),
  ];
  /** The line just added by hand, so its name field can take focus. */
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const spentAtTouched = useRef(false);

  /* A new expense, or a plan being bought, is kept as a draft on this device
     until it is added: leave halfway through checking a scanned receipt, and
     it is still here. Edits to a saved expense are not. */
  const slot: DraftSlot | null = editing ? null : planId ? { kind: "plan", planId } : { kind: "new" };
  const draftId = slot && user ? draftKey(user.id, teamId, slot) : null;
  /** The draft this form reopened, if any. */
  const [draft] = useState(() => (draftId ? readDraft<FormDraft>(draftId) : null));
  /** The form as it opened: kept only once it differs from this. */
  const pristine = useRef<string | null>(null);
  /** Added or thrown away: nothing more to keep. */
  const finished = useRef(false);

  function restore(saved: FormDraft, people: Member[], me: string) {
    const ids = new Set(people.map((m) => m.user_id));
    const names = saved.guests ?? [];
    setGuests(names);
    const limitedTo = saved.splitMember ?? (saved.payerOnly ? saved.payerId : null);
    setSplitMember(names.length && limitedTo && ids.has(limitedTo) ? limitedTo : null);
    setExcludePayer(Boolean(saved.excludePayer));
    setTitle(saved.title);
    setNote(saved.note);
    for (const name of names) ids.add(guestKey(name));
    setPayerId(ids.has(saved.payerId) ? saved.payerId : me);
    setSpentAt(saved.spentAt);
    spentAtTouched.current = saved.spentAtTouched;
    setCategoryId(saved.categoryId);
    setShopId(saved.shopId);
    setShopNotice(saved.shopNotice);
    // Whoever has left the team since can no longer be on a line.
    setItems(saved.items.map((item) => {
      const userIds = item.userIds.filter((id) => ids.has(id));
      return {
        ...item,
        key: nextKey(),
        userIds,
        weights: userIds.length === item.userIds.length ? item.weights : undefined,
      };
    }));
  }

  /* Defaults for a new expense: me paying, everyone splitting. */
  if (!editing && !loaded && team.data && user) {
    setLoaded(true);
    if (draft) restore(draft.data, team.data.members, user.id);
    else setPayerId(user.id);
  }

  /* Populate from an existing expense exactly once. */
  if (editing && !loaded && existing.data && team.data) {
    setLoaded(true);
    const e: Expense = existing.data;
    setTitle(e.title);
    setNote(e.note);
    setPayerId(payerKey(e));
    setSpentAt(e.spent_at);
    setCategoryId(e.category_id ?? "");
    setShopId(e.shop_id ?? "");
    const names = receiptGuests(e);
    setGuests(names);
    const included = e.shares.flatMap((s) => "user_id" in s ? [s.user_id] : []);
    setSplitMember(names.length && included.length === 1 ? included[0] : null);
    setExcludePayer(!!e.payer_guest_name && !e.shares.some((s) => shareKey(s) === payerKey(e)));
    setItems(e.split_mode === "total"
      ? [{
          key: nextKey(),
          name: e.title,
          amount: toMajorString(e.total, e.currency),
          userIds: e.shares.map(shareKey),
          // Keep a historical weighted split exact until its participant list is changed.
          weights: Object.fromEntries(e.shares.map((share) => [
            shareKey(share), names.length ? share.weight ?? "1" : String(Math.abs(share.amount) || (e.total === 0 ? 1 : 0)),
          ])),
        }]
      : e.items.map((item) => ({
          key: nextKey(),
          name: item.name,
          amount: toMajorString(item.total, e.currency),
          categoryId: item.category_id ?? undefined,
          userIds: item.shares.map(shareKey),
          weights: Object.fromEntries(item.shares.map((share) => [shareKey(share), share.weight ?? "1"])),
          quantity: item.quantity,
          unitPrice: item.unit_price,
          productId: item.product_id ?? undefined,
          // A line saved at a shop without a product was kept out on purpose.
          track: item.product_id !== null || !e.shop_id,
          onSale: item.on_sale,
          regularUnitPrice: item.regular_unit_price ?? undefined,
        })));
  }

  // A draft of this purchase already holds the plan's lines, as last left.
  if (planId && !planLoaded && planned.data && team.data && !draft) {
    setPlanLoaded(true);
    setTitle(planned.data.title);
    setNote(planned.data.note);
    setCategoryId(planned.data.category_id ?? "");
    setItems(planned.data.items.map((item) => ({
      key: nextKey(),
      name: item.name,
      amount: item.total === null ? "" : toMajorString(item.total, currency),
      userIds: members.map((member) => member.user_id),
    })));
  }

  const itemsTotal = useMemo(
    () => items.reduce((sum, item) => sum + (toMinor(item.amount, currency) ?? 0), 0),
    [items, currency],
  );

  const formReady = loaded && (!planId || planLoaded || Boolean(draft));
  useEffect(() => {
    if (!draftId || !formReady || finished.current) return;
    const data: FormDraft = {
      title, note, payerId, spentAt, spentAtTouched: spentAtTouched.current,
      categoryId, shopId, shopNotice, guests, splitMember, excludePayer,
      items: items.map(({ key: _key, ...item }) => item),
    };
    const snapshot = JSON.stringify(data);
    // A reopened draft stays a draft; a fresh form becomes one once touched.
    pristine.current ??= draft ? "" : snapshot;
    if (snapshot === pristine.current || (!title.trim() && !items.length && !guests.length)) removeDraft(draftId);
    else writeDraft(draftId, data, { title: title.trim(), total: itemsTotal, lines: items.length, currency });
  }, [draftId, formReady, draft, title, note, payerId, spentAt, categoryId, shopId, shopNotice, guests, splitMember, excludePayer, items, itemsTotal, currency]);

  function deleteDraft() {
    finished.current = true;
    if (draftId) removeDraft(draftId);
    navigate(back.to);
  }

  /* What the linked goods cost elsewhere, for the comparisons under each line. */
  const productIds = useMemo(
    () => [...new Set(items.flatMap((item) => (item.track !== false && item.productId ? [item.productId] : [])))].sort(),
    [items],
  );
  const linked = useProducts(teamId, { ids: productIds, limit: 200 }, Boolean(shopId) && productIds.length > 0);
  const productsById = useMemo(
    () => new Map<string, Product>((linked.data?.items ?? []).map((product) => [product.id, product])),
    [linked.data],
  );
  const basket = useMemo(() => {
    const lines = items
      .filter((item) => item.track !== false && item.productId)
      .map((item) => ({ productId: item.productId!, quantity: item.quantity, total: toMinor(item.amount, currency) ?? 0 }));
    return {
      tracked: lines.length,
      shops: shopId ? basketElsewhere(lines, productsById, shopId) : [],
      vsUsual: shopId ? receiptVsUsual(lines, productsById) : { saved: 0, compared: 0 },
    };
  }, [items, productsById, shopId, currency]);
  const shopName = shops.data?.find((shop) => shop.id === shopId)?.name ?? null;

  const itemPreview = useMemo(() => {
    const perUser = new Map<string, number>();
    for (const item of items) {
      const value = toMinor(item.amount, currency);
      if (value === null || item.userIds.length === 0) continue;
      const split = previewEqualSplit(value, item.userIds.map((id) => Number(item.weights?.[id] ?? "1")));
      item.userIds.forEach((id, i) => perUser.set(id, (perUser.get(id) ?? 0) + split[i]));
    }
    return perUser;
  }, [items, currency]);

  /* ------------------------------------------------------------- submit */

  const save = useMutation({
    mutationFn: () => {
      const base = {
        title: title.trim(),
        ...payerInput(payerId),
        spent_at: spentAt,
        note,
        category_id: categoryId || null,
        shop_id: shopId || null,
      };
      const body = {
        ...base,
        split_mode: "items",
        items: items.map((item) => ({
          name: item.name.trim(),
          total: toMinor(item.amount, currency) ?? 0,
          quantity: item.quantity,
          unit_price: item.unitPrice,
          category_id: item.categoryId ?? null,
          shares: picking
            ? item.userIds.map((id) => shareInput(id, item.weights?.[id]))
            : [{ user_id: user!.id, weight: "1" }],
          product_id: item.track === false ? null : item.productId ?? null,
          product_name: item.productName || null,
          levels: item.track === false ? null : item.levels ?? null,
          track: item.track !== false,
          on_sale: Boolean(item.onSale),
          regular_unit_price: item.regularUnitPrice ?? null,
        })),
      };
      return expenseId
        ? api<Expense>(`/teams/${teamId}/expenses/${expenseId}`, { method: "PUT", body })
        : planId
        ? api<Expense>(`/teams/${teamId}/plans/${planId}/complete`, { body })
        : api<Expense>(`/teams/${teamId}/expenses`, { body });
    },
    onSuccess: (expense) => {
      finished.current = true;
      if (draftId) removeDraft(draftId);
      invalidate();
      if (expense.price_changes.length > 0) {
        setReview(initialAnswers(expense.price_changes));
        window.scrollTo({ top: 0 });
      } else {
        navigate(listPath);
      }
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && !changingPayment && !scan.scanning && !save.isPending) save.mutate();
  }

  /* --------------------------------------------------------- validation */

  const problems: string[] = [];
  if (addingGuest) problems.push(t("Add the guest or cancel first."));
  if (!title.trim()) problems.push(t("Give it a name."));
  if (items.length === 0) problems.push(t("Add at least one line."));
  if (items.some((i) => !i.name.trim())) problems.push(t("Every line needs a name."));
  if (items.some((i) => toMinor(i.amount, currency) === null))
    problems.push(t("Every line needs an amount."));
  if (picking && items.some((i) => i.userIds.length === 0))
    problems.push(t("Every line needs at least one person on it."));
  if (guests.some((name) => name !== payingGuest && !items.some((item) => item.userIds.includes(guestKey(name)))))
    problems.push(t("Select at least one line for each guest or remove them."));
  if (savedDirect.some((s) => s.guest_paid && (!samePayer || !items.some((item) => item.userIds.includes(shareKey(s))))))
    problems.push(t("Undo the payment before removing a participant who paid or changing the payer."));
  const valid = problems.length === 0;

  /* ------------------------------------------------------------- render */

  const back = {
    to: planId ? `/teams/${teamId}/plans/${planId}` : listPath,
    label: personal ? t("Personal expenses") : team.data?.name ?? t("Back"),
  };

  if (team.isPending || (editing && existing.isPending) || (planId && planned.isPending)) {
    return (
      <AppShell back={back}>
        <Skeleton className="mb-6 h-9 w-56" />
        <Card className="h-96" />
      </AppShell>
    );
  }

  if (planId && planned.isError) {
    return <AppShell back={back}><Card><ErrorState message={t("Could not load this plan.")} onRetry={() => planned.refetch()} /></Card></AppShell>;
  }

  if (team.isError || (editing && existing.isError)) {
    return <AppShell back={back}><Card><ErrorState message={t("Could not load this expense.")} onRetry={() => {
      if (team.isError) team.refetch();
      if (existing.isError) existing.refetch();
    }} /></Card></AppShell>;
  }

  const updateItem = (key: string, patch: Partial<ItemDraft>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch, ...(patch.userIds ? { weights: undefined } : {}) } : i)));

  function applyParsed(receipt: ReceiptScan, parsed: ParsedReceiptItem[]) {
    const shopTitle = receipt.shop.name || receipt.merchant;
    if (shopTitle && !title) setTitle(shopTitle);
    // A shop already chosen by hand stays; the notice says if the receipt disagrees.
    if (receipt.shop.shop_id && !shopId) setShopId(receipt.shop.shop_id);
    if (receipt.shop.shop_id || receipt.shop.name || receipt.merchant) {
      setShopNotice({ match: receipt.shop, merchant: receipt.merchant });
    }
    if (!editing && !spentAtTouched.current && receipt.purchased_at)
      setSpentAt(receipt.purchased_at);
    // Default: everyone is on every line. Deselecting is the quick edit.
    setItems((list) => [...list, ...parsed.map((item) => ({
        key: nextKey(),
        name: item.name,
        amount: item.total === null ? "" : toMajorString(item.total, currency),
        userIds: defaults,
        quantity: item.quantity ?? undefined,
        unitPrice: item.unit_price ?? undefined,
        productId: item.product_id ?? undefined,
        productName: item.product_name ?? undefined,
        productMatch: item.product_match,
        levels: item.levels ?? undefined,
        track: true,
        onSale: item.on_sale,
        regularUnitPrice: item.regular_unit_price ?? undefined,
    }))]);
    scan.finish();
  }

  function addLine() {
    const key = nextKey();
    setFocusKey(key);
    setItems((list) => [...list, { key, name: "", amount: "", userIds: defaults }]);
  }

  const scanUnavailable = config.data?.receipt_scanning === false;
  const started = Boolean(title.trim() || items.length);
  const cancel = () => navigate(back.to);

  /* Pinned to the bottom edge: the primary action never scrolls out of reach. */
  const bar = (
    <div className="flex flex-col gap-2">
      <FormError message={save.error instanceof ApiError ? t(save.error.message) : null} />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {!valid && started && (
          <p className="text-[13px] text-muted sm:order-last sm:ml-2" aria-live="polite">
            {problems[0]}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            type="submit"
            form="expense-form"
            full
            className="sm:w-auto"
            loading={save.isPending}
            disabled={!valid || scan.scanning || changingPayment}
          >
            {t(editing ? "Save changes" : planId ? "Record purchase" : personal ? "Add personal expense" : "Add expense")}
          </Button>
          {/* Wide screens only: on a phone the header's back button is the way out.
              Wrapped because the button's own display class would beat `hidden`. */}
          <div className="hidden sm:block">
            <Button type="button" variant="ghost" onClick={cancel}>
              {t("Cancel")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  /** Under a line: which product it is and what that is, whether it was on sale, and how its price compares. */
  function linePrice(item: ItemDraft) {
    const paid = toMinor(item.amount, currency);
    const product = item.productId ? productsById.get(item.productId) : undefined;
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <ProductLinker
            teamId={teamId}
            currency={currency}
            lineName={item.name}
            link={{ productId: item.productId, productName: item.productName, productMatch: item.productMatch, track: item.track !== false }}
            product={product}
            onChange={(link) => updateItem(item.key, link)}
          />
          {item.track !== false && (
            <button
              type="button"
              aria-pressed={Boolean(item.onSale)}
              onClick={() => updateItem(item.key, { onSale: !item.onSale })}
              className={cx(
                "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors",
                "active:scale-[0.95] active:duration-0 pointer-coarse:px-3 pointer-coarse:py-1.5",
                item.onSale ? "border-transparent bg-price-low-soft text-price-low" : "border-line text-muted hover:text-body",
              )}
            >
              {t("% On sale")}
            </button>
          )}
        </div>
        {item.track !== false && product?.levels && (
          // What the linked good is remembered as, set in under its name past the tag icon.
          <LevelTree levels={product.levels} compact className="pl-5" />
        )}
        {item.track !== false && product && paid !== null && paid > 0 && (
          <PriceVerdict paid={paidPerUnit(paid, item.quantity)} product={product} shopId={shopId} currency={currency} className="self-start" />
        )}
      </div>
    );
  }

  if (review) {
    const done = () => navigate(listPath);
    const reviewBar = (
      <div className="flex flex-col gap-2">
        <FormError message={reviewPrices.error instanceof ApiError ? reviewPrices.error.message : null} />
        <div className="flex gap-2">
          <Button type="button" full className="sm:w-auto" loading={reviewPrices.isPending}
            onClick={() => reviewPrices.mutate(review, { onSuccess: done })}>
            {t("Save prices")}
          </Button>
          <Button type="button" variant="ghost" disabled={reviewPrices.isPending} onClick={done}>
            {t("Decide later")}
          </Button>
        </div>
      </div>
    );
    return (
      <AppShell back={back} bar={reviewBar}>
        <PageTitle
          title={t(review.length === 1 ? "A price has changed" : "Some prices have changed")}
          subtitle={t("The expense is saved. Should these become the shop's prices?")}
        />
        <Card className="p-4 sm:p-5">
          <PriceReview answers={review} onChange={setReview} currency={currency} />
        </Card>
        <p className="mt-3 px-1 text-[12px] text-muted">
          {t("Decide later, and they wait under Prices, marked “price changed”.")}
        </p>
      </AppShell>
    );
  }

  return (
    <AppShell back={back} bar={bar}>
      <PageTitle title={t(editing ? (personal ? "Edit personal expense" : "Edit expense") : planId ? "Complete purchase" : personal ? "Add personal expense" : "Add an expense")}
        subtitle={personal ? t("Only you can see this expense. No notifications are sent.") : planId ? t("Fill in the prices and choose who shares each item.") : undefined} />

      {draft && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
          <p className="min-w-0 flex-1 text-[13px] text-muted">
            {t("Draft from {time}, not added yet. It waits on this device until you add it.", {
              time: new Date(draft.savedAt).toLocaleString(language === "ru" ? "ru-RU" : "en-US", {
                day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
              }),
            })}
          </p>
          <Button type="button" size="sm" variant="ghost" className="-mr-2" onClick={deleteDraft}>
            {t("Delete draft")}
          </Button>
        </Card>
      )}

      {/* Keep the photo action visible even after the user has typed lines. */}
      <ScanPanel
        flow={scan}
        className="mb-4"
        title={t(editing || started ? "Add from receipt" : "Scan a receipt")}
        hint={t(scanUnavailable
          ? "Receipt scanning is not configured on this server."
          : "Upload, drop, or paste receipt photos. On a phone, you can also take a photo.")}
      >
        <ReceiptScanner
          key={scan.resumeId ?? undefined}
          teamId={teamId}
          jobId={scan.resumeId}
          appendToExisting={items.length > 0}
          onParsed={(receipt) => applyParsed(receipt, receipt.items)}
          onCancel={scan.close}
        />
      </ScanPanel>

      <form id="expense-form" onSubmit={submit} className="flex flex-col gap-4">
        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          <Field label={t("What was it?")}>
            {(id) => (
              <Input
                id={id}
                required
                autoCapitalize="sentences"
                enterKeyHint="next"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("Weekly shop")}
              />
            )}
          </Field>

          {/* Side by side from 360px: both fit, and the amount moves up the screen. */}
          <div className="grid gap-4 min-[360px]:grid-cols-2 min-[360px]:gap-3">
            <Field label={t("Who paid?")}>
              {(id) => (
                <Select id={id} value={addingGuest === "payer" ? "add-payer" : payerId}
                  onChange={(event) => {
                    if (event.target.value === "add-payer") {
                      setAddingGuest("payer");
                      return;
                    }
                    if (addingGuest === "payer") setAddingGuest(null);
                    setPayerId(event.target.value);
                    setExcludePayer(false);
                  }}>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.display_name}
                      {m.user_id === user?.id ? t(" (you)") : ""}
                    </option>
                  ))}
                  {guests.map((name) => (
                    <option key={guestKey(name)} value={guestKey(name)}>{name} · {t("guest")}</option>
                  ))}
                  <option value="add-payer">+ {t("Add guest")}</option>
                </Select>
              )}
            </Field>
            <Field label={t("When?")}>
              {(id) => (
                <Input id={id} type="date" value={spentAt} onChange={(e) => {
                  spentAtTouched.current = true;
                  setSpentAt(e.target.value);
                }} />
              )}
            </Field>
          </div>
          <GuestEditor names={guests} open={addingGuest} onOpen={setAddingGuest} payingGuest={payingGuest}
            iPaid={payerId === user?.id} canLimit={members.length > 1 && guests.length === 0}
            onAdd={(name, onlyPayer, include) => {
              setGuests([...guests, name]);
              if (addingGuest === "payer") {
                setPayerId(guestKey(name));
                setExcludePayer(!include);
              }
              if (onlyPayer) setSplitMember(payerId);
              if (include) setItems((list) => includeGuest(list, name, onlyPayer ? payerId : undefined));
            }}
            onRemove={(name) => {
              if (name === payingGuest) {
                setPayerId(user!.id);
                setExcludePayer(false);
              }
              setGuests(guests.filter((g) => g !== name));
              if (guests.length === 1) setSplitMember(null);
              setItems((list) => removeGuest(list, name, personal && guests.length === 1 ? user?.id : undefined));
            }}
          />
          <ShopPicker
            teamId={teamId}
            value={shopId}
            onChange={setShopId}
            hint={t("Optional. Each line's price is remembered for this shop, so you can compare.")}
          />
          {shopNotice && (
            <ShopMatchCard
              teamId={teamId}
              match={shopNotice.match}
              merchant={shopNotice.merchant}
              shopId={shopId}
              onPick={setShopId}
              onDismiss={() => setShopNotice(null)}
            />
          )}
          {/* Above the lines: chosen with the rest of the header, not after a long receipt. */}
          <CategoryPicker
            teamId={teamId}
            value={categoryId}
            onChange={setCategoryId}
            hint={t("Optional, but it makes the breakdown useful.")}
          />
        </Card>

        {/* ----------------------------------------------------- line items */}
        <div
          ref={scan.resultsRef}
          className="scroll-mt-[calc(var(--header-h)+env(safe-area-inset-top)+1rem)]"
        >
          <Card className="flex flex-col gap-4 p-4 sm:p-5">
            {picking && <p className="text-[13px] text-muted">
              {t("Each line is split equally between the people highlighted on it. Turn someone off a line and they pay nothing towards it.")}
            </p>}

            {items.length === 0 && (
              <p className="hatch rounded-control bg-surface-2 px-3 py-6 text-center text-sm text-muted">
                {t("No lines yet. Add one by hand, or scan a receipt.")}
              </p>
            )}
            {items.length > 0 && !shopId && (
              <p className="-mt-1 flex items-center gap-1.5 text-[12px] text-muted">
                <TagIcon />
                {t("Choose where you bought it to remember these prices and compare shops.")}
              </p>
            )}

            {/* A flat list rather than a box per line: on a phone every
                pixel of width goes to the item name. */}
            <ul className="-mt-1 flex flex-col divide-y divide-line">
              {items.map((item) => (
                <li key={item.key} className="flex flex-col gap-2.5 py-3.5 first:pt-1">
                  <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
                    <div className="min-w-0">
                      <label htmlFor={`${item.key}-name`} className="mb-1.5 block text-[12px] text-muted">{t("Name")}</label>
                      <Input
                        id={`${item.key}-name`}
                        autoFocus={item.key === focusKey}
                        autoCapitalize="sentences"
                        enterKeyHint="next"
                        value={item.name}
                        onChange={(e) => updateItem(item.key, { name: e.target.value })}
                        placeholder={t("Item")}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor={`${item.key}-price`} className="mb-1.5 block text-[12px] text-muted">{t("Price")}</label>
                      <MoneyInput
                        id={`${item.key}-price`}
                        enterKeyHint="done"
                        value={item.amount}
                        onChange={(e) => updateItem(item.key, { amount: e.target.value })}
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      {picking && (
                      <PeoplePicker
                        size="sm"
                        members={members}
                        guests={guests}
                        selected={item.userIds}
                        onToggle={(id) =>
                          updateItem(item.key, {
                            userIds: item.userIds.includes(id)
                              ? item.userIds.filter((x) => x !== id)
                              : [...item.userIds, id],
                          })
                        }
                      />
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={t("Remove {name}", { name: item.name || t("Item") })}
                      onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                      className={cx(
                        "-mr-1.5 grid size-8 shrink-0 place-items-center rounded-button text-muted",
                        "transition-colors hover:bg-surface-2 hover:text-body active:bg-surface-2 active:duration-0",
                        "pointer-coarse:-my-0.5 pointer-coarse:size-10",
                      )}
                    >
                      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <path d="M4 4l8 8M12 4l-8 8" />
                      </svg>
                    </button>
                  </div>
                  {shopId && linePrice(item)}
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={addLine}>
                  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M8 3v10M3 8h10" />
                  </svg>
                  {t("Add a line")}
                </Button>
                {!scan.scanning && (editing || started) && (
                  <Button type="button" variant="secondary" size="sm" onClick={scan.open}>
                    <CameraIcon />
                    {t("Add from receipt")}
                  </Button>
                )}
              </div>
              <p className="text-sm text-muted">
                {t("Total")} <Money minor={itemsTotal} currency={currency} className="font-medium" />
              </p>
            </div>

            {picking && itemPreview.size > 0 && (
              <ul className="flex flex-col divide-y divide-line rounded-control bg-surface-2 px-3">
                {receiptPeople(members, guests).map(({ id, name, guest }) => {
                  const amount = itemPreview.get(id);
                  const myShare = guests.length > 0 && id === user?.id;
                  if (amount === undefined && !myShare) return null;
                  const label = myShare ? t("Your share") : name;
                  if (amount === undefined || id === payerId || (!guest && !payingGuest)) {
                    return <li key={id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                      <span className="truncate text-body">{label}{guest && ` · ${t("guest")}`}</span>
                      <Money minor={amount ?? 0} currency={currency} />
                    </li>;
                  }
                  const saved = savedDirect.find((s) => shareKey(s) === id);
                  const paid = samePayer ? saved?.guest_paid ?? 0 : 0;
                  return <li key={id} className="py-2.5">
                    <GuestBalance preview name={label} amount={amount} paid={paid} member={!guest} guestPayer={payingGuest}
                      mine={payerId === user?.id} currency={currency} />
                    {expenseId && saved && samePayer && saved.amount === amount && amount !== paid &&
                      <div className="mt-1">
                        <PaymentButton key={`${saved.id}-${paid}`} {...guestTransfer(name, savedPayerName, amount - paid)}
                          currency={currency} receipt={existing.data?.title} disabled={changingPayment || save.isPending}
                          loading={payment.isPending && payment.variables.shareId === saved.id}
                          onConfirm={() => payment.mutate({ expenseId, shareId: saved.id, previous: paid, paid: amount })} />
                      </div>}
                  </li>;
                })}
              </ul>
            )}
            {expenseId && savedDirect.map((share) => {
              const last = recent.data?.find((row) => row.guest_share_id === share.id);
              if (!share.guest_paid && !last) return null;
              const name = "guest_name" in share ? share.guest_name : nameOf(share.user_id);
              return <div key={share.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
                <span className="min-w-0 wrap-anywhere">
                  {t("Already paid · {name}", { name })}{" "}
                  <Money minor={share.guest_paid} currency={currency} />
                </span>
                {last ? <UndoButton key={last.id} payment={last} currency={currency}
                  disabled={changingPayment || save.isPending} loading={undo.isPending && undo.variables.id === last.id}
                  onUndo={() => undo.mutate(last)} />
                  : recent.isSuccess && !recent.isFetching && <PaymentButton action="reset"
                    {...guestTransfer(name, savedPayerName, share.guest_paid)}
                    currency={currency} receipt={existing.data?.title} disabled={changingPayment || save.isPending}
                    onConfirm={() => payment.mutate({ expenseId, shareId: share.id, previous: share.guest_paid, paid: 0 })} />}
              </div>;
            })}
            {savedDirect.length > 0 && recent.isError && <p role="alert" className="text-sm text-muted">
              {t("Could not load recent payments.")}{" "}
              <button type="button" className="underline" onClick={() => recent.refetch()}>{t("Try again")}</button>
            </p>}
            <PaymentError error={payment.error ?? undo.error} />
          </Card>
        </div>

        {shopId && (basket.shops.length > 0 || basket.vsUsual.saved !== 0) && (
          <Card className="p-4 sm:p-5">
            <h2 className="mb-2 text-sm font-semibold text-body">{t("How this receipt did")}</h2>
            <BasketComparison shops={basket.shops} tracked={basket.tracked} currency={currency}
              shopName={shopName} vsUsual={basket.vsUsual} />
          </Card>
        )}

        <Card className="p-4 sm:p-5">
          <Field label={t("Note")} hint={t("Anything worth remembering later.")}>
            {(id) => (
              <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} />
            )}
          </Field>
        </Card>

        {editing && (
          /* Kept away from the save button, down in the page, so it is never hit by reflex. */
          <Button
            type="button"
            variant="danger"
            className="mt-2 w-full sm:w-auto sm:self-start"
            disabled={changingPayment}
            loading={remove.isPending}
            onClick={() => {
              if (window.confirm(t(personal ? "Delete this personal expense?" : "Delete this expense? Balances will be recalculated."))) {
                const receipt = existing.data;
                remove.mutate(expenseId!, { onSuccess: () => {
                  cancel();
                  if (receipt) shredReceipt(receipt.title, formatMoney(receipt.total, currency));
                } });
              }
            }}
          >
            {t("Delete expense")}
          </Button>
        )}
        {remove.isError && <FormError message={t("Could not delete the expense. Please try again.")} />}
      </form>
    </AppShell>
  );
}
