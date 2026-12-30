import type { GuestShare, MemberShare } from "./types";

// Drafts and line pickers use strings. Keep the two namespaces distinct even
// when a guest has the same name as a member, or a name that looks like a UUID.
const PREFIX = "guest:";

export function guestKey(name: string) {
  return PREFIX + name;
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
