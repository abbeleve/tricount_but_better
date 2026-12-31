import type { Budget, BudgetTotals, DailySpending, PeopleSpending, PersonSpending } from "./types";

export type SpendingPeriod = "week" | "month" | "year";
export const SPENDING_PERIODS: SpendingPeriod[] = ["week", "month", "year"];

export interface SpendingBucket {
  start: string;
  end: string;
  // A future bucket is unknown, rather than a day with zero spending.
  total: number | null;
  expenseCount: number;
}

// UTC is used only for arithmetic on date-only values, avoiding DST gaps.
// The caller supplies today's date from the viewer's local calendar.
function calendarDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}
function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
export function addDays(value: string, amount: number): string {
  const date = calendarDate(value);
  date.setUTCDate(date.getUTCDate() + amount);
  return iso(date);
}
export function periodStart(value: string, period: SpendingPeriod): string {
  const date = calendarDate(value);
  if (period === "week") date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  if (period === "month") date.setUTCDate(1);
  if (period === "year") date.setUTCMonth(0, 1);
  return iso(date);
}
export function shiftPeriod(start: string, period: SpendingPeriod, amount: number): string {
  const date = calendarDate(periodStart(start, period));
  if (period === "week") date.setUTCDate(date.getUTCDate() + amount * 7);
  if (period === "month") date.setUTCMonth(date.getUTCMonth() + amount);
  if (period === "year") date.setUTCFullYear(date.getUTCFullYear() + amount);
  return iso(date);
}
export function sumSpending(days: DailySpending[], start: string, end: string, today: string) {
  let total = 0;
  let expenseCount = 0;
  for (const day of days) {
    if (day.date >= start && day.date < end && day.date <= today) {
      total += day.total;
      expenseCount += day.expense_count;
    }
  }
  return { total, expenseCount };
}
export function periodBuckets(
  days: DailySpending[], period: SpendingPeriod, anchor: string, today: string,
): SpendingBucket[] {
  const start = periodStart(anchor, period);
  const end = shiftPeriod(start, period, 1);
  const buckets: SpendingBucket[] = [];
  for (let cursor = start; cursor < end;) {
    const next = period === "year" ? shiftPeriod(cursor, "month", 1) : addDays(cursor, 1);
    const value = sumSpending(days, cursor, next, today);
    buckets.push({ start: cursor, end: next, total: cursor > today ? null : value.total, expenseCount: value.expenseCount });
    cursor = next;
  }
  return buckets;
}
export function historyBuckets(
  days: DailySpending[], period: SpendingPeriod, last: string, today: string, count = 12,
): SpendingBucket[] {
  const end = periodStart(last, period);
  return Array.from({ length: count }, (_, i) => {
    const start = shiftPeriod(end, period, i - count + 1);
    const next = shiftPeriod(start, period, 1);
    const value = sumSpending(days, start, next, today);
    return { start, end: next, total: start > today ? null : value.total, expenseCount: value.expenseCount };
  });
}
export function spendingChange(current: number, previous: number): number | null {
  return previous === 0 ? (current === 0 ? 0 : null) : (current - previous) / Math.abs(previous) * 100;
}
export function chartDomain(values: (number | null)[]): { min: number; max: number } {
  const known = values.filter((value): value is number => value !== null);
  const min = Math.min(0, ...known);
  const max = Math.max(0, ...known);
  return { min: min < 0 ? min * 1.15 : 0, max: max > 0 ? max * 1.15 : min === 0 ? 1 : 0 };
}

/** Who paid at the till, or whose share it was. Across everyone, either adds up to the team's spending. */
export type SpendingMeasure = "paid" | "share";
export const SPENDING_MEASURES: SpendingMeasure[] = ["share", "paid"];

export interface SpendingScope {
  teamId: string;
  currency: string;
  personal: boolean;
  person?: { ids: string[]; name: string; measure: SpendingMeasure };
}

export interface ExpenseAnchor {
  x: number;
  y: number;
  trigger: HTMLElement | SVGRectElement;
  keyboard: boolean;
}

export function expenseAnchor(trigger: ExpenseAnchor["trigger"], pointer?: { clientX: number; clientY: number }): ExpenseAnchor {
  if (pointer) return { x: pointer.clientX, y: pointer.clientY, trigger, keyboard: false };
  const rect = trigger.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, trigger, keyboard: true };
}

/** Anchor the near edge so the popup grows away from the tap as receipts load. */
export function expensePosition({ x, y }: Pick<ExpenseAnchor, "x" | "y">, width: number, height: number) {
  const gap = 10;
  const box = Math.min(352, width - gap * 2);
  const left = x + box + 2 * gap <= width ? x + gap : Math.max(gap, x - gap - box);
  const above = y > height / 2;
  const offset = (above ? height - y : y) + gap;
  return {
    left, width: box, maxHeight: Math.min(400, height - offset - gap),
    ...(above ? { bottom: offset } : { top: offset }),
  };
}

export function spendingParams(
  start: string, end: string, today: string, person?: SpendingScope["person"], category?: string,
) {
  const params = new URLSearchParams({ start, end: end > today ? addDays(today, 1) : end });
  if (person) {
    params.set("measure", person.measure);
    for (const id of person.ids) params.append("person", id);
  }
  if (category) params.set("category", category);
  return params.toString();
}

/** The jar shows how much income is left. Refunds can exceed all recorded spending. */
export function budgetCoinCount({ income, remaining }: BudgetTotals, capacity: number): number {
  if (remaining <= 0) return 0;
  if (remaining >= income) return capacity;
  return Math.max(1, Math.round(remaining / income * capacity));
}

/** Include entries dated later in the selected month. */
export function budgetDays(month: string, budget: Pick<Budget, "entries" | "spending">) {
  const income = new Map<string, number>();
  for (const entry of budget.entries) {
    income.set(entry.received_at, (income.get(entry.received_at) ?? 0) + entry.amount);
  }
  const spending = new Map(budget.spending.map((day) => [day.date, day.total]));
  const last = calendarDate(`${month}-01`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return Array.from({ length: last.getUTCDate() }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    return { date, income: income.get(date) ?? 0, spent: spending.get(date) ?? 0, hasExpenses: spending.has(date) };
  });
}

export interface SpendingSeries {
  /** A user id, or "others" for everyone folded together past the last hue. */
  id: string;
  ids: string[];
  name: string;
  isMember: boolean;
  days: DailySpending[];
}

/** One series per person, in the order given, so each keeps its hue. There are
 * `limit` hues and they are never reused: with more people than that, the
 * last hue's place goes to everyone from there on, as one "others" series. */
export function personSeries(people: PersonSpending[], measure: SpendingMeasure, limit = 8): SpendingSeries[] {
  const series = people.map((person) => ({
    id: person.user_id, ids: [person.user_id], name: person.display_name, isMember: person.is_member, days: person[measure],
  }));
  if (series.length <= limit) return series;
  const rest = series.slice(limit - 1);
  return [...series.slice(0, limit - 1), {
    id: "others", ids: rest.map((person) => person.id), name: "", isMember: true,
    days: rest.flatMap((person) => person.days),
  }];
}

/** The guest series for the payer and the consumer can be different. Keep
 * individuals selectable even if the chart groups them with other people. */
export function spendingPeople(
  data: PeopleSpending, measure: SpendingMeasure, selected: string,
  names: { guests: string; others: string },
) {
  const guestDays = measure === "share" ? data.guests : data.guests_paid;
  const people = guestDays?.length
    ? [...data.people, {
        user_id: "guests", display_name: names.guests, is_member: false, paid: data.guests_paid ?? [], share: data.guests,
      }]
    : data.people;
  const lines = personSeries(people, measure).map((series, index) => ({
    ...series,
    name: series.id === "others" ? names.others : series.name,
    color: series.id === "others" ? "var(--chart-bar)" : `var(--chart-person-${index + 1})`,
  }));
  const others = lines.find((line) => line.id === "others");
  const individual = others && people.find((p) => p.user_id === selected && others.ids.includes(selected));
  const chosen = individual
    ? { ...personSeries([individual], measure)[0], color: others.color }
    : lines.find((line) => line.id === selected);
  return { people, lines, others, chosen };
}

export type SpendingPeople = ReturnType<typeof spendingPeople>;
