import { cacheLife } from "next/cache";
import { profile } from "@/content/profile";

/** A post as the blog publishes it in /posts.json (built from its markdown, newest first). */
export type BlogPost = { slug: string; title: string; subtitle: string; minutes: number; href: string };

/** How many recent posts the Writing page and the in-game reading garden show. */
export const RECENT_POSTS = 15;

const isPost = (p: unknown): p is Omit<BlogPost, "href"> =>
  !!p && typeof p === "object" && typeof (p as BlogPost).slug === "string" && typeof (p as BlogPost).title === "string";

/**
 * The newest posts from the live blog. Refreshed every hour, so a new post shows up here
 * without a portfolio deploy. If the blog can't be reached, this returns [] and is retried
 * a few minutes later; the pages then only offer the link to the blog.
 */
export async function getRecentPosts(limit = RECENT_POSTS): Promise<BlogPost[]> {
  "use cache";
  try {
    const res = await fetch(`${profile.links.blog}/posts.json`);
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { posts?: unknown[] };
    const posts = (body.posts ?? []).filter(isPost).slice(0, limit);
    cacheLife("hours");
    return posts.map((p) => ({
      slug: p.slug,
      title: p.title,
      subtitle: typeof p.subtitle === "string" ? p.subtitle : "",
      minutes: typeof p.minutes === "number" ? p.minutes : 0,
      href: `${profile.links.blog}/posts/${encodeURIComponent(p.slug)}`,
    }));
  } catch {
    cacheLife("minutes");
    return [];
  }
}
