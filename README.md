# Kamalan C S · Explorable 3D Portfolio

**Live:** https://kamalan-cs.vercel.app · **Contact:** [cskamalan@gmail.com](mailto:cskamalan@gmail.com)

A portfolio you can play: a New York-style city where you land as Kamalan, Spider-Man or Iron Man, and
each plaza holds part of my work. Every page also works as a plain website, with no 3D required.

## The city

| Place | What's there |
|---|---|
| **About** | Summary, experience, skills, education, achievements |
| **AI projects** | LLM, RAG, vector search, transformer OCR and agent-evaluation projects |
| **Projects** | Full-stack projects with architecture diagrams and stacks |
| **Products** | CSBROS, my product studio, and csbros companion (sold on csbros.in) |
| **Freelance** | Services and client work |
| **Writing** | My latest blog posts, pulled live from the blog |
| **Contact** | Email |

Controls: **WASD** / arrows to move, mouse to look, **E** to open a place, **M** for the map, **T** to change suit, **H** for help.
On touch screens, use the joystick and drag to look. Sound is off until you turn it on.

## Engineering

| Concern | Approach |
|---|---|
| Framework | Next.js 16 (App Router, Cache Components, static prerendering), React 19, TypeScript strict, Tailwind CSS 4 |
| 3D | three.js r186 + React Three Fiber 9: procedural city, rigged heroes, suit-up cinematics, swing and flight physics |
| State | zustand bridge between scene and DOM; per-frame work lives in refs and the frame loop, never in React state |
| Content | Typed data in `src/content/`, the single source for the city, pages and SEO; blog posts and LeetCode stats are fetched live and cached hourly |
| Performance | On-demand 3D chunk, parallel shader compile, frozen shadow map, static batching, quality profiles with FPS step-down |
| Accessibility | Semantic DOM UI over the canvas, native `<dialog>` panels, full keyboard support, reduced-motion cuts, a no-WebGL path |
| Resilience | WebGL-unsupported fallback, context-loss recovery, error boundary |

```
src/
  app/            routes: home, (site)/about|projects|products|services|writing|contact, api/posts (latest blog posts), SEO files
  content/        typed portfolio data (edit here)
  components/     site UI, project cards, concept art, architecture diagrams
  game/           the city game: city/, heroes, rigs, suit-up, HUD, motion controls
  experience/     the dimensional fall into the city
  world/          shared panels, store and scene helpers
scripts/          visual generation, hero capture, Lighthouse, a11y, link check, 3D flow automation
docs/             plan, performance, deployment, content guide, licensing and limitations
```

## Develop

```bash
npm install
npm run dev            # http://localhost:3000 (generates project art first)
npm run check          # lint + typecheck + unit tests
npm run build && npm start
```

Copy `.env.example` to `.env.local` to configure the site URL and contact email delivery ([deployment guide](docs/04-deployment.md)).

## Verification scripts (run against a production server)

| Script | Checks |
|---|---|
| `scripts/lighthouse.mjs` | Lighthouse mobile + desktop for every page |
| `scripts/a11y.mjs` | axe-core WCAG 2.2 AA on every page and in-world dialog |
| `scripts/check-links.mjs` | Every link on the site resolves |
| `scripts/world-flow.mjs`, `world-districts.mjs`, `world-tour.mjs` | 3D load timing, renderer stats, travel to every district, full guided tour |
| `scripts/world-edge.mjs` | No-WebGL, reduced motion, context loss, touch joystick, keyboard-only |
| `scripts/measure-bundle.mjs` | Gzipped JS/CSS per route and largest chunks |

## Docs

[Content inventory](docs/01-content-inventory.md) · [Plan](docs/02-implementation-plan.md) · [Performance](docs/03-performance.md) ·
[Deployment](docs/04-deployment.md) · [Content guide](docs/05-content-guide.md) · [Licensing & limitations](docs/06-licensing-and-limitations.md)

---

Built by **Kamalan C S**, a software engineer working across full-stack, AI/RAG and cloud. [LinkedIn](https://www.linkedin.com/in/kamalan-cs-829679241/) · [GitHub](https://github.com/kamalan2k4) · [Blog](https://blogs-of-kamal.vercel.app) · cskamalan@gmail.com
