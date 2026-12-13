import type { Product, Service } from "./types";

/** csbros.in sells and serves the app: checkout per platform, then the download and licence key. */
const CSBROS_SITE = "https://csbros.in";

export const products: Product[] = [
  {
    slug: "csbros-companion",
    name: "csbros companion",
    tagline: "A desktop character that reminds you to drink water.",
    description:
      "An animated 3D character flies or swings onto your screen, hands you a glass of water, and leaves when you answer. Pick your character, set how often it visits, and pause it for the day whenever you like. Pay once and it's yours: a licence key activates it on your computer, and after that one-time activation it works offline, with no account, subscription or ads.",
    status: "Available",
    version: "0.1.0",
    released: "2026-10-22",
    price: "₹99 one-time",
    platforms: [
      { label: "Windows", requires: "Windows 10 or 11, 64-bit", size: "108 MB", href: `${CSBROS_SITE}/buy?for=windows` },
      { label: "macOS", requires: "macOS 12+, Intel or Apple Silicon", size: "225 MB", href: `${CSBROS_SITE}/buy?for=mac` },
    ],
    features: [
      "Characters perform live in 3D on your desktop",
      "Reminders every 30 min to 8 hours, or a custom interval",
      "Pause for today, show me now, remind me later",
      "Five-step guided setup",
      "Works offline after a one-time licence activation",
      "No subscription, no ads, no account",
    ],
    site: CSBROS_SITE,
    media: [
      { src: "/media/csbros/app-welcome.webp", alt: "csbros companion welcome screen", width: 759, height: 953 },
      { src: "/media/csbros/app-how-it-works.webp", alt: "csbros companion explaining how a visit works", width: 759, height: 953 },
    ],
    projectSlug: "csbros-companion",
  },
];



export const services: Service[] = [
  {
    id: "product-build",
    title: "Full-stack product builds",
    summary: "From idea to deployed product: UI, API, database, auth and payments, built so the next engineer can keep going.",
    deliverables: ["Product scoping", "React / Next.js front end", "Node.js or Spring Boot API", "Auth, roles and payments", "Deployment and handover docs"],
    stack: ["Next.js", "React", "Node.js", "Spring Boot", "PostgreSQL", "MongoDB"],
  },
  {
    id: "ai-features",
    title: "AI & RAG features",
    summary: "Assistants grounded in your own data: document ingestion, vector search, LLM integration and safe server-side APIs.",
    deliverables: ["Document ingestion and chunking", "Vector database setup", "Grounded Q&A endpoints", "Prompt design and guardrails"],
    stack: ["Python", "FastAPI", "LangChain", "ChromaDB", "OpenAI / Gemini"],
  },
  {
    id: "dashboards",
    title: "Admin consoles & dashboards",
    summary: "Secure internal tools with role-based access, data tables, analytics and one-click reporting.",
    deliverables: ["RBAC design", "Data grids and filters", "Charts", "PDF / Excel export"],
    stack: ["React", "TypeScript", "Firebase", "TanStack Table", "Recharts"],
  },
  {
    id: "cloud-devops",
    title: "Cloud, CI/CD & performance",
    summary: "Containerise, automate and speed up: Docker, CI pipelines, cloud deployment and Core Web Vitals tuning.",
    deliverables: ["Dockerisation", "GitHub Actions / Jenkins pipelines", "AWS / Vercel / Firebase deployment", "Lighthouse and Web Vitals audits"],
    stack: ["Docker", "GitHub Actions", "Jenkins", "AWS", "Vercel"],
  },
];
