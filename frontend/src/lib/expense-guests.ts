import type { Expense, GuestShare, MemberShare } from "./types";

// Drafts and line pickers use strings. Keep the two namespaces distinct even
// when a guest has the same name as a member, or a name that looks like a UUID.
const PREFIX = "guest:";

export function guestKey(name: string) {
  return PREFIX + name;
}

export function payerInput(key: string) {
  return key.startsWith(PREFIX)
    ? { payer_id: null, payer_guest_name: key.slice(PREFIX.length) }
    : { payer_id: key, payer_guest_name: null };
}

export function payerKey(expense: Expense) {
  return expense.payer_id ?? guestKey(expense.payer_guest_name!);
}

/** A payer who did not consume anything still belongs in the receipt editor. */
export function receiptGuests(expense: Expense) {
  const names = expense.shares.flatMap((s) => "guest_name" in s ? [s.guest_name] : []);
  if (expense.payer_guest_name && !names.includes(expense.payer_guest_name)) {
    names.push(expense.payer_guest_name);
  }
  return names;
}

export function directShares(expense: Expense) {
  return expense.shares.filter((s) =>
    "guest_name" in s ? s.guest_name !== expense.payer_guest_name : !!expense.payer_guest_name,
  );
}

/** Positive amounts go to the payer. A refund or overpayment reverses the arrow. */
export function guestTransfer(consumer: string, payer: string, difference: number) {
  return {
    from: difference > 0 ? consumer : payer,
    to: difference > 0 ? payer : consumer,
    amount: Math.abs(difference),
  };
}

export function shareKey(share: MemberShare | GuestShare) {
  return "guest_name" in share ? guestKey(share.guest_name) : share.user_id;
}

export function shareInput(key: string, weight = "1") {
  return key.startsWith(PREFIX)
    ? { guest_name: key.slice(PREFIX.length), weight }
    : { user_id: key, weight };
}

interface Line {
  userIds: string[];
  weights?: Record<string, string>;
}

/** Adding a guest keeps any manual choices unless the payer-only shortcut
 * was explicitly selected. Changing participants means a new equal split. */
export function includeGuest<T extends Line>(lines: T[], name: string, onlyPayer?: string): T[] {
  return lines.map((line) => ({
    ...line,
    userIds: [...(onlyPayer ? [onlyPayer] : line.userIds), guestKey(name)],
    weights: undefined,
  }));
}

export function removeGuest<T extends Line>(lines: T[], name: string, privateOwner?: string): T[] {
  const key = guestKey(name);
  return lines.map((line) => {
    if (!line.userIds.includes(key)) return line;
    const remaining = line.userIds.filter((id) => id !== key);
    // Removing the last guest in a private form hides the participant picker.
    // Otherwise an empty line needs an explicit choice before saving.
    return {
      ...line,
      userIds: privateOwner ? [privateOwner] : remaining,
      weights: undefined,
    };
  });
}
