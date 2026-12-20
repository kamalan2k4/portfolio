import { getLeetCodeStats } from "@/lib/leetcode";

/** Current LeetCode solved counts, for the in-game About panel (refreshed hourly, see lib/leetcode). */
export async function GET() {
  const stats = await getLeetCodeStats();
  return Response.json(stats ? { source: "leetcode", ...stats } : { source: null });
}
