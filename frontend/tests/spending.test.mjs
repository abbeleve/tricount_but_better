import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Exercise the pure calendar helpers without adding a second TS runtime.
const source = await readFile(new URL("../src/lib/spending.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { addDays, periodStart, shiftPeriod, sumSpending, periodBuckets, historyBuckets, spendingChange, chartDomain, personSeries, spendingPeople, spendingParams, budgetDays, budgetCoinCount, expenseAnchor, expensePosition } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const day = (date, total, expense_count = 1) => ({ date, total, expense_count });

test("A tap anchors purchases at the pointer, keyboard activation uses the focused column", () => {
  const trigger = { getBoundingClientRect: () => ({ left: 80, top: 100, width: 20, height: 200 }) };
  assert.deepEqual(expenseAnchor(trigger, { clientX: 83, clientY: 105 }), { x: 83, y: 105, trigger, keyboard: false });
  assert.deepEqual(expenseAnchor(trigger), { x: 90, y: 200, trigger, keyboard: true });
});

test("The nonmodal expense panel stays within mobile and desktop edges as it loads", () => {
  for (const [width, height] of [[320, 568], [844, 390], [1280, 800]]) {
    for (const x of [0, width / 2, width]) {
      for (const y of [0, height / 2, height]) {
        const panel = expensePosition({ x, y }, width, height);
        assert.ok(panel.left >= 10 && panel.left + panel.width <= width - 10);
        assert.ok(panel.maxHeight > 0);
        if (panel.top !== undefined) {
          assert.ok(panel.top > y && panel.top + panel.maxHeight <= height - 10);
        } else {
          assert.ok(height - panel.bottom < y && panel.bottom + panel.maxHeight <= height - 10);
        }
      }
    }
  }
});

test("Monday weeks cross months and years without moving a purchase date", () => {
  assert.equal(periodStart("2026-01-01", "week"), "2025-12-29");
  assert.equal(periodStart("2026-10-04", "week"), "2026-09-28");
  assert.equal(periodStart("2026-10-05", "week"), "2026-10-05");
  assert.equal(shiftPeriod("2026-01-01", "week", -1), "2025-12-22");
});
test("Month and year shifts normalize before arithmetic, including leap years", () => {
  assert.equal(shiftPeriod("2024-03-31", "month", -1), "2024-02-01");
  assert.equal(shiftPeriod("2026-01-31", "month", -1), "2025-12-01");
  assert.equal(shiftPeriod("2024-02-29", "year", -1), "2023-01-01");
  assert.equal(addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(addDays("2024-02-29", 1), "2024-03-01");
  assert.equal(addDays("2026-03-08", 1), "2026-03-09");
});
test("Current totals stop today and previous totals cover the full previous period", () => {
  const days = [day("2026-09-01", 101), day("2026-09-30", 202), day("2026-10-01", 505, 2), day("2026-10-02", 10000)];
  assert.deepEqual(sumSpending(days, "2026-10-01", "2026-11-01", "2026-10-01"), { total: 505, expenseCount: 2 });
  assert.deepEqual(sumSpending(days, "2026-09-01", "2026-10-01", "2026-10-01"), { total: 303, expenseCount: 2 });
});
test("Months have their real length, with zero past days and unknown future days", () => {
  const buckets = periodBuckets([day("2024-02-01", 100)], "month", "2024-02-15", "2024-02-15");
  assert.equal(buckets.length, 29);
  assert.equal(buckets[0].total, 100);
  assert.equal(buckets[14].total, 0);
  assert.equal(buckets[15].total, null);
  assert.equal(periodBuckets([], "month", "2023-02-01", "2026-10-01").length, 28);
  assert.equal(periodBuckets([], "month", "2024-03-01", "2026-10-01").length, 31);
});
test("Year chart aggregates by month and preserves integer amounts and refunds", () => {
  const buckets = periodBuckets([day("2026-01-01", 101), day("2026-01-31", 202, 2), day("2026-02-01", -50), day("2026-12-01", 999)], "year", "2026-10-01", "2026-10-01");
  assert.equal(buckets.length, 12);
  assert.equal(buckets[0].total, 303);
  assert.equal(buckets[0].expenseCount, 3);
  assert.equal(buckets[1].total, -50);
  assert.equal(buckets[9].total, 0);
  assert.equal(buckets[10].total, null);
});
test("History includes empty periods and respects Monday weeks across years", () => {
  const history = historyBuckets([day("2025-12-31", 123), day("2026-01-05", 456)], "week", "2026-01-05", "2026-01-05", 3);
  assert.deepEqual(history.map((b) => b.start), ["2025-12-22", "2025-12-29", "2026-01-05"]);
  assert.deepEqual(history.map((b) => b.total), [0, 123, 456]);
  const years = historyBuckets([day("2024-02-29", 7), day("2026-10-02", 999)], "year", "2026-10-01", "2026-10-01", 3);
  assert.deepEqual(years.map((b) => b.total), [7, 0, 0]);
});
test("Percentages handle zero baselines, drops, and negative net spending", () => {
  assert.equal(spendingChange(100, 0), null);
  assert.equal(spendingChange(0, 0), 0);
  assert.equal(spendingChange(0, 100), -100);
  assert.equal(spendingChange(150, 100), 50);
  assert.equal(spendingChange(-150, -100), -50);
});
test("Chart scale includes refunds and has a usable empty-data range", () => {
  assert.deepEqual(chartDomain([0, null]), { min: 0, max: 1 });
  const domain = chartDomain([-100, 200, null]);
  assert.ok(domain.min < -100 && domain.max > 200);
  assert.equal(chartDomain([-100]).max, 0);
});
test("Each person keeps their place and hue; past the last hue everyone else is one series", () => {
  const person = (id, paid, share = []) => ({ user_id: id, display_name: id.toUpperCase(), is_member: id !== "z", paid, share });
  const people = [person("a", [day("2026-10-01", 300)], [day("2026-10-01", 100)]), person("b", [], [day("2026-10-01", 200)])];
  assert.deepEqual(personSeries(people, "paid").map((s) => [s.id, s.days.length]), [["a", 1], ["b", 0]]);
  assert.deepEqual(personSeries(people, "share")[1].days, [day("2026-10-01", 200)]);

  const crowd = ["a", "b", "c", "d", "z"].map((id) => person(id, [day("2026-10-01", 10)]));
  const folded = personSeries(crowd, "paid", 3);
  assert.deepEqual(folded.map((s) => s.ids), [["a"], ["b"], ["c", "d", "z"]]);
  assert.deepEqual(folded.map((s) => s.id), ["a", "b", "others"]);
  assert.equal(sumSpending(folded[2].days, "2026-10-01", "2026-10-02", "2026-10-13").total, 30);
  assert.equal(personSeries(crowd.slice(0, 3), "paid", 3).length, 3);
});

test("The same chart switches between people and measures within one ledger, keeping guests separate", () => {
  const date = "2026-10-01";
  const names = { guests: "Гости", others: "Остальные" };
  const me = { user_id: "me", display_name: "Маша", is_member: true };
  const group = {
    people: [
      { ...me, share: [day(date, 101)], paid: [day(date, 301)] },
      { ...me, user_id: "other", display_name: "Витя", share: [day(date, 100)], paid: [] },
    ],
    guests: [day(date, 100)],
  };
  const personal = {
    people: [{ ...me, share: [day(date, 25)], paid: [day(date, 49)] }],
    guests: [day(date, 24)],
  };
  const shared = spendingPeople(group, "share", "me", names);
  assert.deepEqual(shared.chosen.days, [day(date, 101)]);
  assert.deepEqual(shared.lines.map((s) => s.id), ["me", "other", "guests"]);
  const privateView = spendingPeople(personal, "share", "guests", names);
  assert.deepEqual(privateView.lines.map((s) => s.name), ["Маша", "Гости"]);
  assert.deepEqual(privateView.chosen.days, [day(date, 24)]);
  assert.equal(spendingPeople(personal, "share", "other", names).chosen, undefined);
  const paid = spendingPeople(group, "paid", "guests", names);
  assert.equal(paid.chosen, undefined);
  assert.deepEqual(paid.lines.map((s) => s.id), ["me", "other"]);
  assert.deepEqual(paid.lines[0].days, [day(date, 301)]);
  assert.equal(group.people.length, 2);
});

test("Guest payments use the full receipt on the paid chart, even without a guest share", () => {
  const date = "2026-12-31";
  const names = { guests: "Гости", others: "Остальные" };
  const data = {
    people: [{ user_id: "me", display_name: "Маша", is_member: true, share: [day(date, 750)], paid: [] }],
    guests: [], guests_paid: [day(date, 750)],
  };
  const paid = spendingPeople(data, "paid", "guests", names);
  assert.deepEqual(paid.chosen.days, data.guests_paid);
  assert.deepEqual(paid.chosen.ids, ["guests"]);
  assert.equal(spendingPeople(data, "share", "guests", names).chosen, undefined);
  const shared = { ...data, guests: [day(date, 100)], guests_paid: [day(date, 850)] };
  assert.deepEqual(spendingPeople(shared, "paid", "guests", names).chosen.days, shared.guests_paid);
  assert.deepEqual(spendingPeople(shared, "share", "guests", names).chosen.days, shared.guests);
});

test("People beyond the palette can still be selected without including their neighbours", () => {
  const data = {
    people: Array.from({ length: 10 }, (_, i) => ({
      user_id: String(i), display_name: `Member ${i}`, is_member: true, share: [day("2026-09-10", i)], paid: [],
    })),
    guests: [day("2026-09-10", 35)],
  };
  const names = { guests: "Guests", others: "Everyone else" };
  const view = spendingPeople(data, "share", "9", names);
  assert.deepEqual(view.others.ids, ["7", "8", "9", "guests"]);
  assert.deepEqual(view.chosen.ids, ["9"]);
  assert.deepEqual(view.chosen.days, [day("2026-09-10", 9)]);
  assert.deepEqual(spendingPeople(data, "share", "guests", names).chosen.days, data.guests);
});

test("Details follow the chosen people, measure and category, ending after today at the latest", () => {
  const person = { ids: ["a", "b"], measure: "paid" };
  const params = new URLSearchParams(spendingParams("2024-02-01", "2024-03-01", "2024-02-28", person, "none"));
  assert.deepEqual(params.getAll("person"), ["a", "b"]);
  assert.equal(params.get("measure"), "paid");
  assert.equal(params.get("category"), "none");
  assert.equal(params.get("end"), "2024-02-29");
  assert.equal(spendingParams("2024-02-29", "2024-03-01", "2024-04-02"), "start=2024-02-29&end=2024-03-01");
});

test("Budget jar reflects the unspent share, including zero, deficits and excess refunds", () => {
  const coins = (income, spent) => budgetCoinCount({ income, spent, remaining: income - spent }, 32);
  assert.equal(coins(43193127, 17065077), 19);
  assert.equal(coins(1000, 500), 16);
  assert.equal(coins(1000, 999), 1);
  assert.equal(coins(1000, 1000), 0);
  assert.equal(coins(1000, 1100), 0);
  assert.equal(coins(0, 0), 0);
  assert.equal(coins(0, -10), 32);
  assert.equal(coins(1000, -100), 32);
});

test("Budget shows all calendar days, combines income, and preserves net refunds", () => {
  const days = budgetDays("2024-02", {
    entries: [{ received_at: "2024-02-01", amount: 240 }, { received_at: "2024-02-01", amount: 50 }],
    spending: [day("2024-02-01", 100), day("2024-02-03", 0, 2), day("2024-02-29", -40)],
  });
  assert.equal(days.length, 29);
  assert.deepEqual(days[0], { date: "2024-02-01", income: 290, spent: 100, hasExpenses: true });
  assert.deepEqual(days[1], { date: "2024-02-02", income: 0, spent: 0, hasExpenses: false });
  assert.equal(days[2].hasExpenses, true);
  assert.deepEqual(days.at(-1), { date: "2024-02-29", income: 0, spent: -40, hasExpenses: true });
  assert.equal(budgetDays("2025-02", { entries: [], spending: [] }).length, 28);
  assert.equal(budgetDays("9999-12", { entries: [], spending: [] }).length, 31);
});
