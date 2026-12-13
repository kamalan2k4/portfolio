/** LeetCode stats and their wording; no server code, so client panels can import it. */
export type LeetCodeStats = { solved: number; easy: number; medium: number; hard: number; badge: string | null };

export const leetCodeTitle = (s: LeetCodeStats) => `${s.solved} LeetCode problems solved`;
export const leetCodeDetail = (s: LeetCodeStats) => `${s.easy} easy · ${s.medium} medium · ${s.hard} hard${s.badge ? `, plus the ${s.badge}` : ""}`;
