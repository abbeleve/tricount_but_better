import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/budget.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { budgetSeries } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("six calendar months include refunds and gaps; the daily net starts at zero each month", () => {
  const { months, daily, hasActivity } = budgetSeries([
    { date: "2023-08-31", income: 10000, spent: 0 },
    { date: "2023-09-01", income: 900, spent: 0 },
    { date: "2024-02-02", income: 0, spent: 200 },
    { date: "2024-02-29", income: 301, spent: -50 },
  ], "2024-02", "2024-03-01");
  assert.equal(hasActivity, true);
  assert.deepEqual(months.map((row) => row.month), ["2023-09", "2023-10", "2023-11", "2023-12", "2024-01", "2024-02"]);
  assert.deepEqual(months[0], { month: "2023-09", income: 900, spent: 0 });
  assert.deepEqual(months.at(-2), { month: "2024-01", income: 0, spent: 0 });
  assert.deepEqual(months.at(-1), { month: "2024-02", income: 301, spent: 150 });
  assert.equal(daily.length, 29);
  assert.equal(daily[0].total, 0);
  assert.equal(daily[27].total, -200);
  assert.deepEqual(daily.at(-1), { start: "2024-02-29", total: 151 });
});

test("future balances stop after the last recorded date, without forecasting", () => {
  const series = budgetSeries([{ date: "2026-12-10", income: 45, spent: 0 }], "2026-12", "2026-12-09");
  assert.equal(series.daily[9].total, 45);
  assert.equal(series.daily[10].total, null);
  const empty = budgetSeries([], "2027-01", "2026-12-09");
  assert.equal(empty.hasActivity, false);
  assert.ok(empty.daily.every((day) => day.total === null));
});
