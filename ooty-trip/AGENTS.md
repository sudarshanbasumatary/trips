# AGENTS.md — Travel Itinerary Archive Context

## Project Overview
Static, offline-ready, dynamic HTML itineraries generated from Markdown plans for personal road trips—starting with the **Bengaluru – Ooty – Bandipur Road Trip (Dec 23–26, 2026)**—intended to be archived in Git and hosted as static pages (GitHub Pages, Cloudflare Pages, or Netlify).

## Key Files & Structure
- **Source Markdown:** `Bengaluru_Ooty_Bandipur_Itinerary_Updated.md`
- **Generated Site Folder (`ooty-trip/` or `<trip-slug>/`):**
  - `index.html` — Self-contained dynamic itinerary page (inline CSS + JS, zero external dependencies).
  - `robots.txt` — Blocks search engine indexing (`User-agent: *` / `Disallow: /`).
- **Multi-Trip Convention (for GitHub Pages / archive repo):**
  - Store each trip in its own subfolder (e.g., `ooty-2026/index.html`, `<trip-slug>/index.html`).
  - Keep a root `robots.txt` (and optional root `index.html` linking to all trips).

## Architecture & UX Conventions
When creating or updating itinerary HTML pages:
1. **100% Offline-First Single File:** Inline all CSS and JS; use system/web-safe fonts and avoid external CDN dependencies so pages render reliably in low-network forest/hill areas (e.g., Mudumalai, Bandipur, Thummanatty).
2. **Dynamic Alternate Plans:**
   - Provide **Quick Plan Presets** (e.g., *Recommended*, *Max Viewpoints*, *Relaxed*, *Backup/Sold-Out*, *Rainy/Misty Swap*).
   - Provide **Per-Day Plan Switchers** and route toggles (e.g., Kalhatty Ghat vs. Gudalur uphill backup) that dynamically update timelines, highlight changed stops, and recalculate estimated distance, return ETA, and the at-a-glance summary table.
3. **State Persistence & Shareable Links:**
   - Persist selected plans and checklist items in `localStorage`.
   - Sync active day selections to the URL hash (e.g., `#d1=optA&g=0&d2=primary&d3=primary&d4=primary`) and include a **Copy Plan Link** button so travel companions open the exact selected alternate plan.
4. **Interactive Checklists & Print Support:**
   - Include checkable logistics/booking checklists with live progress counters.
   - Include `@media print` CSS that hides navigation/controls and cleanly prints the active custom plan.
5. **Visual Style:**
   - Nature/road-trip palette (deep forest greens `#132a1e`/`#1c3d2c`, warm amber accents `#d99334`, clean white cards on soft neutral background `#f3f5f2`) with color-coded badges for vehicle modes (`PWR Mode`, `B Mode`), strict cutoffs, rail logistics, and alternate stops.

## Privacy & Security Rules (Strict)
- **Never commit PII or booking secrets:** Do NOT include traveler names, phone numbers, email addresses, vehicle registration numbers, IRCTC PNRs, safari/hotel confirmation numbers, e-Pass QR images, or ID documents in HTML or Markdown files (Git history preserves deleted data).
- **Block search crawlers:** Always include `<meta name="robots" content="noindex, nofollow" />` in `<head>` and `robots.txt` (`Disallow: /`).
- **Hosting notes:**
  - *GitHub Pages (free)* requires a public repo—keep personal identity decoupled from pre-trip dates/stays.
  - *Private Git archive alternative:* Push to a **private** GitHub repo connected to **Cloudflare Pages** or **Netlify** for free HTTPS auto-deploy (Cloudflare Access can optionally gate access by email).

## Verification Checklist
After editing any itinerary `index.html`, run a Node script to verify:
1. `<meta name="robots" content="noindex, nofollow" />` is present and `robots.txt` blocks `/`.
2. Inline `<script>` compiles with zero syntax errors (`new Function(script)`).
3. All `PRESETS` reference valid day option keys in `ITINERARY`.
4. URL hash encode/decode (`buildPlanHash` / `readHashPlan`) round-trips accurately and safely ignores invalid values.
