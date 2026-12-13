import { getLeetCodeStats } from "@/lib/leetcode";

/** Current LeetCode solved counts, for the in-game About panel (refreshed hourly, see lib/leetcode). */
export async function GET() {
  return Response.json(await getLeetCodeStats());
}
