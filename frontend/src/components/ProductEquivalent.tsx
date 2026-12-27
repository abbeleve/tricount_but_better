import { useState } from "react";
import { useProducts } from "../hooks/queries";
import { useI18n } from "../lib/i18n";
import { formatMoney, toMinor } from "../lib/money";
import { buyingPower } from "../lib/prices";
import type { SpendingCategory } from "../lib/types";
import { Button, Input, MoneyInput, Select } from "./ui";

/** Compare the currently visible spending only. Custom prices stay on this device. */
export function ProductEquivalent({ teamId, currency, rows }: {
  teamId: string; currency: string; rows: SpendingCategory[];
}) {
  const { t, language } = useI18n();
  const [category, setCategory] = useState("all");
  const [choice, setChoice] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [search, setSearch] = useState("");
  const products = useProducts(teamId, { q: search.trim(), sort: "recent", limit: 100 });
  const items = (products.isPlaceholderData ? [] : products.data?.items ?? [])
    .filter((item) => item.best_price !== null && item.best_price > 0);
  const own = choice === "custom" || (!items.length && !products.isFetching && !search);
  const product = own ? undefined : items.find((p) => p.id === choice) ?? items[0];
  const shop = product?.prices.find((row) => row.shop_id === product.best_shop_id);
  const selected = rows.find((row) => (row.category_id ?? "none") === category);
  const total = selected?.total ?? rows.reduce((sum, row) => sum + row.total, 0);
  const unitPrice = own ? toMinor(price, currency) : product?.best_price;
  const byWeight = !!product?.levels?.by_weight;
  const amount = buyingPower(total, unitPrice, byWeight);
  const title = product?.name ?? (name.trim() || t("Custom product"));
  const count = amount === null ? "" : amount.toLocaleString(language, { maximumFractionDigits: 3 });

  return <div className="mt-4 min-w-0 rounded-control bg-surface-2 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h5 className="text-sm font-semibold">🛒 {t("What could that buy?")}</h5>
      {items.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => {
        const alternatives = items.filter((p) => p.id !== product?.id);
        setChoice(alternatives[Math.floor(Math.random() * alternatives.length)].id);
      }}>{t("Shuffle product")}</Button>}
    </div>
    <div aria-live="polite" className="mt-1 break-words text-sm">
      {amount !== null && unitPrice ? <>
        <p className="text-base font-medium [overflow-wrap:anywhere]">
          <strong className="tabular text-xl">{count}{byWeight && ` ${t("kg")}`}</strong> {byWeight ? "·" : "×"} {title}
        </p>
        <p className="text-xs text-muted [overflow-wrap:anywhere]">
          {selected && `${selected.emoji} ${selected.category_id ? selected.name : t("No category")} · `}
          {formatMoney(total, currency)} · {byWeight ? `${formatMoney(unitPrice, currency)} / ${t("kg")}`
            : t("at {price} each", { price: formatMoney(unitPrice, currency) })}
          {shop && ` · ${shop.shop_name}`}
        </p>
      </> : <p className="text-xs text-muted">{total <= 0 ? t("No positive spending in this selection.")
        : own ? t("Enter a unit price to compare.") : products.isFetching ? t("Loading…") : t("No matching prices.")}</p>}
    </div>
    <details className="mt-2" open={own && !choice}>
      <summary className="cursor-pointer text-xs font-medium text-muted">{t("Choose category and product")}</summary>
      <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2">
        <Select aria-label={t("By category")} value={selected ? category : "all"} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">{t("All categories")}</option>
          {rows.map((r) => <option key={r.category_id ?? "none"} value={r.category_id ?? "none"}>
            {r.emoji} {r.category_id ? r.name : t("No category")}{r.personal && ` · ${t("Personal expenses")}`}
          </option>)}
        </Select>
        <Select aria-label={t("Product")} value={own ? "custom" : product?.id ?? ""} onChange={(e) => setChoice(e.target.value)}>
          {!product && !own && <option value="" disabled>{t(products.isFetching ? "Loading…" : "No matching prices.")}</option>}
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          <option value="custom">{t("Custom product")}</option>
        </Select>
        {(search || (products.data?.total_count ?? 0) > 100) &&
          <Input type="search" maxLength={120} aria-label={t("Search products")} placeholder={t("Search products")}
            value={search} onChange={(e) => { setChoice(""); setSearch(e.target.value); }} />}
        {own && <>
          <Input aria-label={t("Custom product")} placeholder={t("Custom product")} value={name}
            maxLength={100} onChange={(e) => setName(e.target.value)} />
          <MoneyInput aria-label={t("Unit price")} placeholder={`${t("Unit price")} · ${currency}`}
            value={price} onChange={(e) => setPrice(e.target.value)} />
        </>}
      </div>
      <p className="mt-2 text-xs text-muted">{t("Uses the lowest current price in the group. Custom prices are not saved.")}</p>
    </details>
  </div>;
}
