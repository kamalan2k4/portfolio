/** LeetCode stats and their wording; no server code, so client panels can import it. */
export type LeetCodeStats = { solved: number; easy: number; medium: number; hard: number; badge: string | null };

/** Null stats (LeetCode unreachable) give wording with no numbers in it. */
export const leetCodeTitle = (s: LeetCodeStats | null) => (s ? `${s.solved} LeetCode problems solved` : "Solving problems on LeetCode");
export const leetCodeDetail = (s: LeetCodeStats | null) =>
  s ? `${s.easy} easy · ${s.medium} medium · ${s.hard} hard${s.badge ? `, plus the ${s.badge}` : ""}` : "Daily practice in Java; see the profile for current numbers";
