import { cacheLife } from "next/cache";

import type { LeetCodeStats } from "./leetcode-format";

export type { LeetCodeStats } from "./leetcode-format";
export { leetCodeDetail, leetCodeTitle } from "./leetcode-format";

const USERNAME = "Tzjc9aKApH";


type GqlResponse = {
  data?: {
    matchedUser?: {
      submitStatsGlobal?: { acSubmissionNum?: { difficulty: string; count: number }[] };
      badges?: { displayName: string }[];
    } | null;
  };
};

/** The best "N Days Badge" (lifetime submission badge), e.g. "500 Days Badge". */
function topDaysBadge(badges: { displayName: string }[] = []) {
  const days = badges
    .map((b) => /^(\d+) Days Badge$/.exec(b.displayName))
    .filter((m): m is RegExpExecArray => !!m)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  return days[0]?.[0] ?? null;
}

/**
 * Solved counts straight from LeetCode's public profile data, refreshed hourly. There are no
 * stored numbers: if LeetCode can't be reached this returns null (retried in a few minutes)
 * and the pages show the achievement without numbers.
 */
export async function getLeetCodeStats(): Promise<LeetCodeStats | null> {
  "use cache";
  try {
    const res = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", referer: "https://leetcode.com" },
      body: JSON.stringify({
        query: "query($u:String!){matchedUser(username:$u){submitStatsGlobal{acSubmissionNum{difficulty count}} badges{displayName}}}",
        variables: { u: USERNAME },
      }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const user = ((await res.json()) as GqlResponse).data?.matchedUser;
    const counts = Object.fromEntries((user?.submitStatsGlobal?.acSubmissionNum ?? []).map((c) => [c.difficulty, c.count]));
    if (typeof counts.All !== "number" || counts.All <= 0) throw new Error("no stats");
    cacheLife("hours");
    return { solved: counts.All, easy: counts.Easy ?? 0, medium: counts.Medium ?? 0, hard: counts.Hard ?? 0, badge: topDaysBadge(user?.badges) };
  } catch {
    cacheLife("minutes");
    return null;
  }
}
