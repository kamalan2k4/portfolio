import type { Metadata } from "next";
import { profile } from "@/content/profile";
import { PageIntro } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: "Contact",
  description: "Email Kamalan C S about software engineering roles or freelance projects.",
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <>
      <PageIntro eyebrow="Contact" title="Let's build something">
        <p>{profile.availability} The quickest way to reach me is email. I usually reply within a day.</p>
      </PageIntro>
      <div className="mt-10 max-w-xl">
        <a href={`mailto:${profile.email}`} className="glass flex flex-col gap-1 p-6 hover:border-line-strong">
          <span className="text-sm text-stone-dim">Email</span>
          <span className="font-display text-xl font-bold break-all sm:text-2xl">{profile.email}</span>
        </a>
        <p className="mt-6">
          <a href={`mailto:${profile.email}`} className="btn btn-primary">
            Mail me
          </a>
        </p>
      </div>
    </>
  );
}
