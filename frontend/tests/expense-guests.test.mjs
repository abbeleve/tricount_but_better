import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/expense-guests.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { guestKey, guestTransfer, payerInput, payerKey, receiptGuests, directShares,
  shareKey, shareInput, includeGuest, removeGuest } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("Guest confirmation shows the remaining payment in the right direction, including refunds", () => {
  assert.deepEqual(guestTransfer("Оля", "Миша", 60000 - 25000), {
    from: "Оля", to: "Миша", amount: 35000,
  });
  assert.deepEqual(guestTransfer("Оля", "Миша", 40000 - 60000), {
    from: "Миша", to: "Оля", amount: 20000,
  });
});

test("Guest keys round-trip without impersonating a member, even with a UUID as a name", () => {
  const member = "e07f6fbf-d150-431a-b7da-0196d6337175";
  assert.notEqual(shareKey({ user_id: member }), guestKey(member));
  assert.deepEqual(shareInput(member), { user_id: member, weight: "1" });
  assert.deepEqual(payerInput(member), { payer_id: member, payer_guest_name: null });
  assert.equal(payerKey(payerInput(member)), member);
  for (const guest_name of ["Дима", member, "guest:Joe", "__proto__"]) {
    const key = shareKey({ guest_name });
    assert.equal(key, guestKey(guest_name));
    assert.deepEqual(payerInput(key), { payer_id: null, payer_guest_name: guest_name });
    assert.equal(payerKey(payerInput(key)), key);
    assert.deepEqual(shareInput(key, "2.5"), { guest_name, weight: "2.5" });
  }
});

test("A guest payer survives reopening without a share and cannot owe themselves", () => {
  const member = { user_id: "Alex", amount: 400 };
  const guest = { guest_name: "Masha", amount: 400 };
  const own = { guest_name: "Alex", amount: 400 };
  const expense = { ...payerInput(guestKey("Alex")), shares: [member, guest] };
  assert.deepEqual(receiptGuests(expense), ["Masha", "Alex"]);
  assert.deepEqual(directShares(expense), [member, guest]);
  const together = { ...expense, shares: [own, member, guest] };
  assert.deepEqual(receiptGuests(together), ["Alex", "Masha"]);
  assert.deepEqual(directShares(together), [member, guest]);
  assert.deepEqual(directShares({ ...together, ...payerInput("Alex") }), [own, guest]);
});

test("Adding a guest respects per-line choices or explicitly splits the whole receipt with the payer", () => {
  const lines = [
    { name: "Tea", userIds: ["me", "bob"], weights: { me: "2", bob: "1" } },
    { name: "Cake", userIds: ["carol"] },
  ];
  const guest = guestKey("Дима");
  const joined = includeGuest(lines, "Дима");
  assert.deepEqual(joined.map((line) => line.userIds), [["me", "bob", guest], ["carol", guest]]);
  assert.equal(joined[0].weights, undefined);
  assert.deepEqual(includeGuest(lines, "Дима", "me").map((line) => line.userIds),
    [["me", guest], ["me", guest]]);
  assert.deepEqual(lines[0].userIds, ["me", "bob"]);
  assert.deepEqual(lines[0].weights, { me: "2", bob: "1" });
});

test("Removing a guest leaves unrelated lines untouched and never assigns a guest-only line to the team", () => {
  const a = guestKey("Alex"), b = guestKey("Боря");
  const untouched = { userIds: ["me", "bob"], weights: { me: "2", bob: "1" } };
  const lines = [{ userIds: [a] }, { userIds: ["me", a, b] }, untouched];
  const result = removeGuest(lines, "Alex");
  assert.deepEqual(result.map((line) => line.userIds), [[], ["me", b], ["me", "bob"]]);
  assert.equal(result[2], untouched);
  assert.deepEqual(removeGuest([lines[0]], "Alex", "me")[0].userIds, ["me"]);
});
