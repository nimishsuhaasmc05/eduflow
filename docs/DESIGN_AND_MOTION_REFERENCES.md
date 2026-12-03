# EduFlow 2.0 — Design System & Motion References

This document records the visual design tokens, 3D/motion architecture, and external design research behind EduFlow 2.0's **Warm Editorial & Cinematic Graphite** interface and **Preserved Banyan Leaf** opening sequence.

---

## 1. Design Research & WebGL / 3D Inspirations

> [!NOTE]
> **Session Provenance, Pinterest QUIC Diagnostic & External Research Audit:**
> - **Host vs. Sandbox:** Host `http://127.0.0.1:9222/json/version` (`Chrome/158.0.8127.37`) was isolated inside the sandbox (`Access is denied` 0x5) but **reachable outside the sandbox** (`BypassSandbox: true`).
> - **Pinterest QUIC Root-Cause Diagnosis (`ERR_QUIC_PROTOCOL_ERROR`):**
>   - On the user's QUIC-enabled Chrome 158 (`9222`), `https://pin.it/7nUnASSEV` resolved to `https://www.pinterest.com/pin/134615476350414939/sent/?invite_code=475db1c9cdf44cb09e930bd99fe3d3ab&sender=238268773945040263&sfo=1` and failed with `ERR_QUIC_PROTOCOL_ERROR`.
>   - Testing via Node HTTPS/TCP (`status: 200`, `1,331,040` bytes) and a temporary isolated Chrome instance launched with `--disable-quic` **succeeded** on the direct pin URL (`https://www.pinterest.com/pin/134615476350414939/`) and public homepage (`https://www.pinterest.com/`).
> - **Inspected Target Pin (`https://www.pinterest.com/pin/134615476350414939/`):**
>   - **Title:** *Website parallax [Video]* — *Transition Website Designs | Web Design Inspiration* (links to `youtu.be`).
>   - **Verified Popularity Indicators:** `1.5k` reactions/likes, `12 Comments`, saved on board *Web* (`2.3k Pins · 11 sections`).
>   - **Remaining Pinterest Limitation:** Unauthenticated `--disable-quic` sessions cannot load `/search/pins/` or the "More like this" feed (`0` additional pins extracted), while the authenticated `9222` session was started with QUIC enabled (`ERR_QUIC_PROTOCOL_ERROR`), so collecting 10+ new authenticated pins remains **BLOCKED** unless the dedicated Chrome `9222` session is launched with `--disable-quic` (prior session artifacts phase1_research_report.md and phase1_research_addendum.md cover `26` previously inspected pins).
> - **External Studios & Design Directories Inspected (`1440×900`):**
>   - **VERIFIED (Full Render / Interactive):** `https://bruno-simon.com/` (`1` WebGL canvas, glowing orbital ring + perspective grid), `https://tympanus.net/codrops/category/playground/` (WebGPU cloth-poster carousel & Astro/GSAP page-transition demos), `https://www.awwwards.com/websites/3d/` (`4,992` indexed 3D sites, editorial grid with *Uprock*, *wawww*, *Shopify Design*), `https://www.siteinspire.com/` (directory featuring *Berry eReader* & *Stripe Press*), `https://recent.design/` (filterable *Motion* / *Web* / *Interface* showcase), `https://press.stripe.com/` (minimalist Swiss editorial header for interactive book releases), `https://www.omegawatches.com/` (dark editorial hero).
>   - **PARTIAL (Preloader / Pre-Hydration Captured within 12s Bounded Wait):** `https://www.hatom.com/` (`1` canvas, 5-phase SVG orbital preloader), `https://lusion.co/` (`3` canvases, full DOM + `000` asset loader), `https://landonorris.com/` (`20` canvases, acid-lime `LOAD NORRIS` focal emblem + career timeline DOM), `https://www.igloo.inc/` (slate monospace preloader), `https://messenger.abeto.co/` & `https://activetheory.net/` (titles loaded, heavy WebGL hydration pending).
>   - **BLOCKED:** `https://godly.website/` (`chrome-error://chromewebdata/` on Chrome; redirects to `https://recent.design/?ref=godly` over HTTP/TCP).

### Key Pinterest & 3D Web Inspirations
- **Layered 3D Focal Geometry & Giant Editorial Type** (*Noomo Labs*, *Beyond Reality*): Layering a real-time 3D centerpiece (`KnowledgeCore3D`) directly in front of large, tight-tracked display typography rather than confining 3D elements to small boxed cards.
- **High-Key Editorial Pacing vs. Dark Spatial Acts** (*Modern Marble Brand 3D*, *Oraenx AI*, *Deep Ocean Theme*): Alternating light warm stone/ivory acts (`#F4EBDD`) with deep oceanic (`#062C3A`) and electric slate (`#10172A`) sections to eliminate uniform dark-navy monotony.
- **Live 3D Website Benchmarks:**
  - **Lando Norris (`landonorris.com`):** Split giant editorial typography framing a centered focal plane, topographic contour lines, and acid-lemon/stencil accents.
  - **Bruno Simon (`bruno-simon.com`):** Full-bleed interactive Three.js canvas with damped pointer/camera interpolation.
  - **Igloo Inc. (`igloo.inc`):** Minimalist monospace chapter loading transitioning into partitioned 3D world chapters.
  - **Awwwards 3D (`awwwards.com/websites/3d/`):** Warm terracotta/amber spotlights over dark stone (*Snapa*) and cream + cobalt frames housing interactive constellation node graphs (*Shopify Exponential*).

---

## 2. Preserved Banyan Leaf Opening Animation (`CinematicIntro.tsx`)

EduFlow 2.0 preserves its signature **Banyan Leaf** opening sequence in [`frontend/src/components/common/CinematicIntro.tsx`](../frontend/src/components/common/CinematicIntro.tsx), wired at the application root in [`frontend/src/App.tsx`](../frontend/src/App.tsx).

### Lifecycle & Transition into `LandingPage.tsx`
1. **Root Mounting (`App.tsx`):** `CinematicIntro` is mounted at the `App` root using in-memory React state (`showIntro`), so it plays once on hard browser refresh and never re-triggers during internal React Router navigations.
2. **Accessibility & Skip Behavior:**
   - Immediately bypassed on mount if `window.matchMedia('(prefers-reduced-motion: reduce)').matches` is `true`.
   - Pressing `Escape` or clicking the top-right `ESC to skip` button immediately triggers `skip()`, dispatching transition/completion events and unmounting.
   - A `5500 ms` hard fallback timer guarantees the user can never be trapped on the intro overlay.
3. **4-Phase Choreography (`3700 ms` nominal timeline):**
   - `inception` (`0–800 ms`): 3D icosahedron vertices converge from deep space on an HTML5 `<canvas>` with `56` Z-warped ambient particles and mouse-damped parallax (`handleMouseMove`).
   - `fusion` (`800–1600 ms`): Gyroscopic astrolabe rings and the central `BrainCircuit` emblem align in `preserve-3d` space with terracotta/amber photon pulses (`#E6A65D`, `#F59E0B`).
   - `typography` (`1600–3700 ms`): Masked kinetic reveal (`animate-video-title-wipe`, `animate-optical-flare-blade`, `animate-eduflow-underline`) of the `EduFlow` wordmark alongside a `000%`–`100%` telemetry gauge (`3400 ms` interpolation).
   - `transition` (`3700 ms+`): Camera dolly-in warp (`cameraZ` acceleration) + `.animate-stage-curtain-lift` curtain lift (`1.5s cubic-bezier(0.77, 0, 0.175, 1)` in `frontend/src/index.css`).
4. **Event Handoff:** Dispatches `eduflow:intro-transition` (`+250 ms` into transition) and `eduflow:intro-complete` (`+700 ms`, when `onComplete` unmounts `CinematicIntro` and reveals `LandingPage.tsx`).

### Maintenance & Modification Guide
- **Timing & Phases:** Adjust `t1` (`800`), `t2` (`1600`), `duration` (`3400`), `t3` (`3700`), and `fallback` (`5500`) in `CinematicIntro.tsx`.
- **Canvas & Emblem Palette:** Edge/node colors (`#E76F45`, `#E6A65D`, `#D9A441`, `#F59E0B`) and radial blooms are defined in `CinematicIntro.tsx`.
- **CSS Keyframes:** Curtain lift (`.animate-stage-curtain-lift`) and wordmark classes (`.brand-eduflow*`) live in [`frontend/src/index.css`](../frontend/src/index.css).

---

## 3. Warm Editorial & Cinematic Graphite Design Tokens

Design tokens are centralized across [`frontend/tailwind.config.js`](../frontend/tailwind.config.js), [`frontend/src/index.css`](../frontend/src/index.css), and `PALETTE_TOKENS` in [`frontend/src/components/common/MotionPrimitives.tsx`](../frontend/src/components/common/MotionPrimitives.tsx).

### Warm Editorial (Light Mode Primary)
| Token / Role | Hex | Usage |
| :--- | :--- | :--- |
| Ivory Canvas (`--ef-bg` / `background.light`) | `#F4EBDD` | Primary page background |
| Cream Surface (`--ef-surface` / `background.light-card`) | `#FAF6EE` | Cards, sticky glass header, elevated panels |
| Sand Tint (`--ef-bg-tint` / `background.light-tint`) | `#EFE3D0` | Subtle section bands, badges, secondary surfaces |
| Terracotta Accent (`--ef-accent` / `brand.terracotta`) | `#E76F45` | Primary CTA highlights, active states, distraction affect |
| Forest Charcoal (`--ef-forest` / `brand.forest`) | `#253B35` | Primary light-mode buttons, attention affect, deep contrast |
| Saffron (`--ef-saffron` / `brand.saffron`) | `#D9A441` | Secondary warm highlight, confusion affect, progress hairline |
| Ink Primary / Body / Muted | `#1D2421` / `#2D3632` / `#5C6660` | High-contrast editorial typography |

### Cinematic Graphite (Dark Mode Primary)
| Token / Role | Hex | Usage |
| :--- | :--- | :--- |
| Graphite Canvas (`--ef-bg` / `background.DEFAULT`) | `#121413` | Dark-mode primary background |
| Graphite Card (`--ef-surface` / `background.card`) | `#1C1F1D` | Dark-mode cards, modals, navigation surfaces |
| Graphite Elevated / Border | `#242825` / `#2C312E` | Hover surfaces and structural hairlines |
| Warm Amber (`--ef-accent-bright` / `brand.amber`) | `#E6A65D` | Dark-mode accent text, 3D core glow, active telemetry |

### Section Spotlight Palettes (`PALETTE_TOKENS` in `MotionPrimitives.tsx`)
- **Playful Editorial (`playful`):** `#F7F3E8` surface with `#243BCE` cobalt and `#E9F05A` acid-lemon badges.
- **Electric Intelligence (`electric`):** `#10172A` deep slate with `#8B5CF6` violet and `#55D6BE` mint for Stage 04 Cognitive Circuit.
- **Oceanic Learning (`oceanic`):** `#062C3A` deep teal with `#7DD3C7` cyan-mint and `#0E7490` accents for calm pathway exploration.

### Typography
- **Display:** `"Outfit"`, `"Plus Jakarta Sans"`, `sans-serif`
- **Body:** `"Plus Jakarta Sans"`, `"Inter"`, `system-ui`, `sans-serif`
- **Telemetry / Mono:** `"IBM Plex Mono"`, `ui-monospace`, `monospace`
