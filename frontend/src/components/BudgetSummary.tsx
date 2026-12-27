import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { prefersReducedMotion } from "../lib/entrance";
import { useI18n } from "../lib/i18n";
import { mountJar } from "../lib/jar";
import { CAPACITY, gravity } from "../lib/jar-motion";
import { formatMoney } from "../lib/money";
import { budgetCoinCount } from "../lib/spending";
import type { BudgetTotals } from "../lib/types";
import { Card, Money, cx } from "./ui";

interface SummaryProps {
  totals: BudgetTotals;
  currency: string;
  ledgerId: string;
  fresh: boolean;
}

function BalanceJar({ totals, currency, ledgerId, fresh }: SummaryProps) {
  const { t } = useI18n();
  const client = useQueryClient();
  const host = useRef<HTMLSpanElement>(null);
  const jar = useRef<ReturnType<typeof mountJar> | null>(null);
  const [motion, setMotion] = useState<"off" | "on" | "blocked">("off");
  const [notice, setNotice] = useState("");
  const count = budgetCoinCount(totals, CAPACITY);
  const label = t("Remaining overall");
  const amount = formatMoney(totals.remaining, currency);
  const negative = totals.remaining < 0;
  const action = t("Shake the jar");
  const sensor = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & {
    requestPermission?: () => Promise<string>;
  }) | undefined;

  async function toggleMotion() {
    if (motion === "on") { setMotion("off"); return; }
    try {
      const allowed = !sensor?.requestPermission || await sensor.requestPermission() === "granted";
      setMotion(allowed ? "on" : "blocked");
    } catch { setMotion("blocked"); }
  }

  useEffect(() => {
    if (motion !== "on") return;
    const timer = window.setTimeout(() => setMotion("blocked"), 4000);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    function stop() { if (reduced.matches) setMotion("off"); }
    function orient(event: DeviceOrientationEvent) {
      if (event.beta === null || event.gamma === null || document.hidden) return;
      window.clearTimeout(timer);
      jar.current?.lean(gravity(event.beta, event.gamma, window.screen.orientation?.angle ?? window.orientation ?? 0));
    }
    reduced.addEventListener("change", stop);
    window.addEventListener("deviceorientation", orient);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("deviceorientation", orient);
      reduced.removeEventListener("change", stop);
      jar.current?.lean(0);
    };
  }, [motion]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useLayoutEffect(() => {
    const scene = mountJar(host.current!, count, label, amount, negative);
    jar.current = scene;
    return () => {
      scene.dispose();
      jar.current = null;
    };
  }, [count, label, amount, negative]);

  // The expense form is a separate route. Remember only the last confirmed
  // totals in this session so returning to Budget can play the change once.
  useLayoutEffect(() => {
    if (!fresh) return;
    const key = ["jar", ledgerId, currency];
    const id = requestAnimationFrame(() => {
      const last = client.getQueryData<BudgetTotals>(key);
      client.setQueryData(key, totals);
      if (!last || last.remaining === totals.remaining || prefersReducedMotion()) return;
      const box = host.current?.getBoundingClientRect();
      if (box && (box.bottom < 100 || box.top > innerHeight)) {
        host.current?.scrollIntoView({ block: "center" });
      }
      jar.current?.balanceChange(budgetCoinCount(last, CAPACITY), totals.remaining > last.remaining);
    });
    return () => cancelAnimationFrame(id);
  }, [client, currency, fresh, ledgerId, totals]);

  return <div className="relative col-span-2 row-start-1 w-full max-w-[21rem] justify-self-center sm:col-span-1 sm:col-start-2">
    <button type="button" title={action} aria-label={`${label}: ${amount}. ${action}`}
      className="relative block aspect-[9/8] w-full cursor-pointer rounded-control"
      onClick={() => {
        const event = jar.current?.shake(prefersReducedMotion());
        if (event) setNotice(event === "burst" ? "Coin storm!" : event === "diamond" ? "You found a diamond!" : "");
      }}>
      <span ref={host} className="budget-jar peer absolute inset-0 block" aria-hidden="true" />
      <span className="hidden flex-col gap-1 peer-empty:flex">
        <span className="text-sm text-muted">{label}</span>
        <strong className="text-lg [overflow-wrap:anywhere]">{amount}</strong>
      </span>
    </button>
    {sensor && navigator.maxTouchPoints > 0 && <button type="button" onClick={toggleMotion} aria-pressed={motion === "on"}
      aria-label={t("Tilt coins with your phone")} title={t("Tilt coins with your phone")}
      className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-muted hover:bg-surface-2 aria-pressed:bg-surface-2 aria-pressed:text-body motion-reduce:hidden">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <g transform="rotate(22 12 12)"><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></g>
        <path d="M3 9A9 9 0 0 1 7 3M3 5v4h4M21 15a9 9 0 0 1-4 6M21 19v-4h-4" />
      </svg>
    </button>}
    <div role="status" className="pointer-events-none absolute inset-x-0 bottom-0 text-xs font-medium">
      {motion === "blocked" || notice ? <span className="inline-block rounded-control bg-raised px-3 py-1 shadow-raised">
        {motion === "blocked" ? t("No motion data. Check sensor permissions.") : t(notice)}
      </span> : null}
    </div>
  </div>;
}

export function BudgetSummary(props: SummaryProps) {
  const { totals, currency } = props;
  const { t } = useI18n();
  return <Card className="min-w-0 overflow-hidden">
    <div className="grid grid-cols-2 items-center gap-y-2 px-3 pt-2 pb-5 text-center sm:grid-cols-[1fr_minmax(250px,36%)_1fr] sm:py-2">
      <BalanceJar {...props} />
      {(["income", "spent"] as const).map((field) => {
        const income = field === "income";
        return <div key={field} className={cx("min-w-0 px-1", !income && "border-l border-line sm:border-0")}>
          <div className="flex items-center justify-center gap-1.5 text-[13px] font-medium text-muted sm:text-sm">
            <svg viewBox="0 0 20 20" aria-hidden="true" className={cx("size-5", income ? "text-[var(--chart-person-3)]" : "text-chart-spending")}>
              <circle cx="10" cy="10" r="10" fill="currentColor" opacity=".14" />
              <path d={income ? "M14 6 6 14 M6 7V14H13" : "M6 14 14 6 M7 6H14V13"}
                stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
            {t(income ? "Income" : "Expenses")}
          </div>
          <Money minor={totals[field]} currency={currency}
            className="mt-1.5 block text-[15px] font-semibold [overflow-wrap:anywhere] sm:text-lg lg:text-2xl" />
        </div>;
      })}
    </div>
  </Card>;
}
