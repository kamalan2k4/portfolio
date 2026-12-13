import type { Metadata } from "next";
import { destinationById } from "@/content/destinations";
import { projectsIn } from "@/content/projects";
import type { DistrictId } from "@/content/types";
import { ProjectCard } from "@/components/project/ProjectCard";
import { PageIntro, Section } from "@/components/ui/Section";

export const metadata: Metadata = {
  title: "Projects",
  description: "Full-stack, AI/RAG, cloud and product work by Kamalan C S, each with its architecture, stack and role.",
  alternates: { canonical: "/projects" },
};

const GROUPS: DistrictId[] = ["ai-dome", "innovation", "creator-bay", "product-city"];

export default function ProjectsPage() {
  return (
    <>
      <PageIntro eyebrow="Projects" title="Things I've designed and shipped">
        <p>Each project shows the idea behind it, how it&apos;s built, and what I did.</p>
      </PageIntro>

      <nav aria-label="Project groups" className="mt-8 flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <a key={g} href={`#${g}`} className="chip hover:text-stone">
            {destinationById(g).name}
          </a>
        ))}
      </nav>

      {GROUPS.map((g) => {
        const d = destinationById(g);
        return (
          <Section key={g} id={g} eyebrow={d.name} title={d.description}>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {projectsIn(g).map((p) => (
                <li key={p.slug} className="flex">
                  <ProjectCard project={p} />
                </li>
              ))}
            </ul>
          </Section>
        );
      })}

    </>
  );
}
