import { getRecentPosts } from "@/lib/blog";

/** The latest blog posts, for the in-game reading garden (refreshed hourly, see lib/blog). */
export async function GET() {
  return Response.json({ posts: await getRecentPosts() });
}
