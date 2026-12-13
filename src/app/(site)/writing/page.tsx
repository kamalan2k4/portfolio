import type { Metadata } from "next";
import { profile } from "@/content/profile";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { PageIntro } from "@/components/ui/Section";
import { getRecentPosts } from "@/lib/blog";

export const metadata: Metadata = {
  title: "Writing",
  description: "Technical writing by Kamalan C S on AI, embedded Linux and Android, video pipelines, web engineering and DSA.",
  alternates: { canonical: "/writing" },
};

export default async function WritingPage() {
  const blog = profile.links.blog;
  const posts = await getRecentPosts();
  return (
    <>
      <PageIntro eyebrow="Writing" title="Notes from what I'm learning">
        <p>
          I write about the things that confused me until they didn&apos;t: AI and the tools around it, embedded Linux and Android, how video reaches a screen, web engineering and DSA. These are my latest posts; the rest are on the blog.
        </p>
      </PageIntro>
      <p className="mt-6">
        <ExternalLink href={blog} className="btn btn-primary">
          Open the blog
        </ExternalLink>
      </p>
      {posts.length > 0 && (
        <>
          <h2 className="sr-only">Latest posts</h2>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2">
            {posts.map((p) => (
              <li key={p.slug} className="glass relative flex flex-col p-5 transition-colors hover:border-line-strong">
                <h3 className="font-display text-lg font-bold leading-snug">
                  <ExternalLink href={p.href} className="after:absolute after:inset-0 hover:text-aqua">
                    {p.title}
                  </ExternalLink>
                </h3>
                {p.subtitle && <p className="mt-2 text-sm leading-relaxed text-stone-dim">{p.subtitle}</p>}
                {p.minutes > 0 && <p className="mt-auto pt-3 font-mono text-xs text-stone-dim">{p.minutes} min read</p>}
              </li>
            ))}
          </ul>
          <p className="mt-8">
            <ExternalLink href={blog} className="link">
              All posts on the blog →
            </ExternalLink>
          </p>
        </>
      )}
    </>
  );
}
