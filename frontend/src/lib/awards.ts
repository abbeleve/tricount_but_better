export const nominations = {
  hamster: { icon: "🐹", name: "Hamster", rule: "Most paid for groceries" },
  whale: { icon: "🐋", name: "Whale", rule: "Largest single purchase" },
  ninja: { icon: "🥷", name: "Ninja", rule: "Longest streak without paying for a purchase" },
  shawarma: { icon: "🍔", name: "Shawarma sponsor", rule: "Most paid for fast food" },
  oligarch: { icon: "🤑", name: "Oligarch", rule: "Most paid for team purchases" },
  paparazzi: { icon: "📸", name: "Paparazzi", rule: "Most successful receipt scans" },
  wizard: { icon: "🧙", name: "Money wizard", rule: "Most paybacks sent" },
} as const;

export type AwardKind = keyof typeof nominations;
export const awardKinds = Object.keys(nominations) as AwardKind[];
export type Wins = Partial<Record<AwardKind, number>>;

export interface TeamAwards {
  month: string;
  awards: { kind: AwardKind; value: number; user_ids: string[] }[];
  collection: { user_id: string; wins: Wins }[];
}

// Wins are counted once per month for each kind, including shared first places.
export function rarity(wins: number) {
  if (wins >= 12) return "Legendary";
  if (wins >= 6) return "Epic";
  if (wins >= 3) return "Rare";
  if (wins >= 1) return "Common";
  return "Locked";
}

/** Among this month's wins show the most collected badge. Never compare raw
 * values across nominations, since days, amounts and scans have different units. */
export function avatarBadges(data?: TeamAwards) {
  const badges = new Map<string, AwardKind>();
  if (!data) return badges;
  const histories = new Map(data.collection.map(({ user_id, wins }) => [user_id, wins]));
  for (const { kind, user_ids } of data.awards) {
    for (const id of user_ids) {
      const current = badges.get(id);
      const wins = histories.get(id);
      if (!current || (wins?.[kind] ?? 0) > (wins?.[current] ?? 0)) badges.set(id, kind);
    }
  }
  return badges;
}
