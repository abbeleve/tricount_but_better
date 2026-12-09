import type { BudgetDay } from "./types";

export function budgetSeries(history: BudgetDay[], month: string, today: string) {
  const first = new Date(`${month}-01T00:00:00Z`);
  const months = new Map<string, { month: string; income: number; spent: number }>();
  for (let offset = -5; offset <= 0; offset++) {
    const start = new Date(first);
    start.setUTCMonth(start.getUTCMonth() + offset);
    if (start.getUTCFullYear() < 1) continue;
    const key = start.toISOString().slice(0, 7);
    months.set(key, { month: key, income: 0, spent: 0 });
  }
  const changes = new Map<string, number>();
  let through = today;
  for (const day of history) {
    const period = day.date.slice(0, 7);
    const bucket = months.get(period);
    if (bucket) {
      bucket.income += day.income;
      bucket.spent += day.spent;
    }
    if (period === month) {
      changes.set(day.date, day.income - day.spent);
      if (day.date > through) through = day.date;
    }
  }
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  let balance = 0;
  const daily = Array.from({ length: last.getUTCDate() }, (_, index) => {
    const start = `${month}-${String(index + 1).padStart(2, "0")}`;
    balance += changes.get(start) ?? 0;
    return { start, total: start <= through ? balance : null };
  });
  return { months: [...months.values()], daily, hasActivity: changes.size > 0 };
}
