<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# SAHFEE DEVELOPER GUIDE & AGENT DIRECTIVES

> **Brand Name:** **Sahfee** (The brand name is strictly "Sahfee"; never hardcode legacy or expiring domains such as `sahfee.tech`)  
> **Distribution & Docs URL:** `https://github.com/webthurwa/sahfee` · GitHub Pages offline verifier & spec at `https://webthurwa.github.io/sahfee/` · Container image at `ghcr.io/webthurwa/sahfee:latest`  
> **Brand & Purpose:** Sahfee (clean, pure, authentic) guarantees physical possession, authentic ownership, and fraud-free transfer of items sold on peer-to-peer marketplaces (Facebook Marketplace, Craigslist, OfferUp).

---

## 1. Development, Updates & Deletion Instructions

Every AI agent, engineer, or contributor modifying this repository must abide by these non-negotiable rules:

1. **Next.js Header Preservation:** Never delete or alter the `<!-- BEGIN:nextjs-agent-rules -->` block at the top of this file.
2. **Living Wiki Synchronization Across All 5 Repos (MANDATORY):** Always read [docs/WIKI.md](./docs/WIKI.md) before making architectural, cryptographic, API, copy, or UX flow changes. Whenever you modify how Sahfee works, add/change an endpoint, security guarantee, or proof state, or make a product trade-off decision in **any** of the 5 Sahfee folders (`sahfee`, `sahfee-android`, `sahfee-ios`, `sahfee-web`, `sahfee-marketplace-demo`), **update [docs/WIKI.md](./docs/WIKI.md) in the same task** explaining both **why** the design was chosen and **how** it works.
3. **5-Repository Parity (`sahfee`, `sahfee-android`, `sahfee-ios`, `sahfee-web`, `sahfee-marketplace-demo`):** Whenever REST API v1 contracts, proof statuses, security controls, privacy modes, HKDF vault schemas, or capture/verification flows change, keep all sibling repositories—including `../sahfee-android`, `../sahfee-ios`, `../sahfee-web` (all marketing pages, `/security`, `/developers`, FAQs, and blog articles), and `../sahfee-marketplace-demo`—factually synchronized.
4. **Brand Name & Zero-Domain Independence:** The application is called **Sahfee**. Never hardcode `sahfee.tech`, `app.sahfee.tech`, `demo.sahfee.tech`, or `@sahfee.tech` emails anywhere in source code, defaults, SDKs, or widgets—Sahfee is 100% GitHub-hosted and self-hostable on any origin (`NEXT_PUBLIC_SAHFEE_ORIGIN` / `localhost:3000`).
3. **Accessibility & Mobile Ergonomics:**
   - Touch targets must be at least $44 \times 44$px (`min-h-[44px] min-w-[44px]`).
   - Contrast ratio must meet WCAG AA ($\ge 4.5:1$ for normal text, $\ge 3:1$ for large text).
   - All interactive icons must have `aria-label` or `title` attributes and visible focus rings.
   - Scoped Live Capture & Frictionless Buyer Verification: Web routes support **Instant Web Live Anchor Capture** (`/`, `/capture`, `/session/[id]`, `/agent/[token]`, `LiveChallengeModal`) with `Permissions-Policy: camera=(self), microphone=(), geolocation=()` and explicit user-tap camera activation (never requested on `/verify` or `/p/[id]`), working immediately in any browser while the hardware-isolated **Sahfee Android app** (`../sahfee-android`) completes Google Play's 14-day closed testing rollout alongside **Sahfee iOS** (`../sahfee-ios`).
4. **Public Verification URL Schema:** Keep clean, predictable public URLs on any self-hosted origin (`/capture` for live anchor capture, `/session/[id]` for cross-device QR handoffs, `/p/[id]` for proofs, `/claim/[token]` for transfers, `/verify` for image checks).
5. **Zero Web3 Jargon on Client Surfaces:** Never expose terms like "wallet address", "mint gas", "smart contract", "NFT", "ERC-721", or "seed phrase" in user interfaces. Use human concepts: "Verified Live Photo", "Proof of Custody", "Transfer to Buyer".
6. **Mobile-First Priority:** Test and verify all layout changes at mobile viewport widths (375px–430px) first before desktop. Marketplace buyers and sellers operate predominantly on mobile browsers.
7. **UI State Completeness:** Every view or interactive component that fetches data, accesses device sensors (camera/microphone/location), or submits actions must explicitly handle all relevant UI states (Empty, Loading, Error, Permission Denied, Success).
8. **Safe Deletions:** When updating APIs, storage adapters, or UI components, ensure previously persisted proofs continue to render without runtime errors.
9. **Type Safety & Next.js Conventions:** Strict TypeScript is required. Follow App Router conventions with standard server and client component boundaries (`'use client'` only where browser APIs like camera, canvas, or clipboard are required).

---

## 2. Technical Wiki & Architectural Choices

### 2.1 The Problem Sahfee Solves
On peer-to-peer marketplaces:
* **Image Hijacking & Ghost Listings:** Scammers download photos of an authentic item listed by a real seller and create a duplicate listing at a lower price to steal deposits.
* **Unauthorized Arbitrage:** Middlemen repost someone else's item at a markup without possessing the item.
* **Loss of Provenance:** Secondary buyers have no trustworthy way to verify if an item is authentic, previously reported stolen, or legitimate.

### 2.2 Core Technical Choices & Rationale

#### A. Tiered Capture: Instant Web Live Anchor + Hardware-Hardened Native Android & iOS Apps
* **Decision:** Support **Instant Web Live Anchor Capture** (`/`, `/capture`, `/session/[id]`) with `Permissions-Policy: camera=(self)` and explicit tap-to-open camera activation alongside the **native Sahfee Android app** (`../sahfee-android`, completing Google Play's 14-day closed testing rollout) and **Sahfee iOS app** (`../sahfee-ios`).
* **Why:** Buyers and competition/marketplace evaluators cannot tolerate an app store install barrier—especially while Google Play enforces a mandatory 14-day closed testing window. Instant Web Live Anchor lets anyone capture, hand off via QR from any phone browser (`/session/[id]`), and verify end-to-end in seconds, while native mobile apps add OS Share Sheet integration and hardware camera pipeline isolation against desktop virtual cameras.

#### B. Next.js App Router (SSR) & Zero-Config Self-Hosting
* **Decision:** Deploy via Next.js App Router (standalone Docker or any Node.js cloud host such as Cloud Run, Fly.io, Railway, or Vercel).
* **Why:**
  1. **Dynamic Open Graph (OG) Previews:** Facebook and WhatsApp link scrapers do not execute client-side JavaScript. SSR is mandatory so that sharing `/p/[id]` from any self-hosted Sahfee origin dynamically generates an authentic preview card showing the proof metadata (and hosted item photo when present).
  2. **Built-in REST API v1:** Handles Ed25519 proof signing, pHash lookups, image serving, and single-use ownership transfers with a pluggable `ProofStorageAdapter` (`local` disk + in-memory pHash index by default; extensible for PostgreSQL, SQLite, or S3/R2).
  3. **Zero-Config Open-Source Dev:** Anyone can run `npm install && npm run dev` or `docker compose up` with zero external accounts or API keys.

#### C. Clean Self-Verifying Photos (Ed25519 + Invisible JPEG Metadata) — Zero Web3/NFT Overhead
* **Decision:** Sign canonical JSON proof manifests with standard **Ed25519** cryptography, publish public keys at `/.well-known/sahfee-keys.json` (JWKS), and embed the signed receipt invisibly inside JPEG `COM` (`SAHFEE:v1:`) metadata. Exported photos remain **100% clean by default** (with an optional corner-badge toggle).
* **Why:** Marketplaces and P2P buyers reject blockchain/NFT friction, gas management, and ugly watermarks. Standard public-key cryptography gives offline-verifiable authenticity with zero crypto dependencies.

#### D. Perceptual Hashing (pHash) Reverse-Image Armor
* **Decision:** Generate 64-bit DCT perceptual hashes (`pHash`) of live-captured photos at creation time.
* **Why:** Platforms like Facebook Marketplace strip EXIF/COM metadata and scammers take screenshots. With perceptual hashing, buyers can paste (`⌘V`) or drop any listing screenshot into `/verify` on their marketplace's Sahfee server to match stripped/compressed images back to the original signed proof and detect stolen photos.

#### E. Unified Single-Use Ownership Transfer, Authorized Agents & Open Marketplace Packaging
* **Transfer & Automatic Agent Kill-Switch:** Sellers generate a single-use expiring transfer token rendered as both a real scannable QR code (for in-person pickup) and a shareable one-time link (`/claim/[token]`). Completing a transfer automatically closes all linked **Authorized Agent** links and agent-uploaded child proofs so sold items cannot remain marketed by brokers.
* **Gallery Multi-Select + 1 Live Anchor Shot (No Burst-Capture Lock-In):** Users can multi-select up to 8 gallery photos gated by 1 live anchor shot (`POST /api/v1/proofs/batch`) with visual consistency checks. Multi-shot burst capture is intentionally avoided to match natural phone camera usage.
* **Zero-PII Recovery & Cascading Privacy Erasure:** Ownership secrets use client-side **HKDF-SHA256** backed by WebAuthn Passkey / Android Credential Manager E2EE vault sync (`/api/v1/vaults/[vaultId]`) plus a printable Recovery Card (`SHF1-...`). Privacy-focused users can enable **Hash-Only Mode** (zero raw image hosting) or invoke **Cascading Erasure** (`POST /api/v1/proofs/erase`).
* **Automated Live Challenge Disputes:** Anyone physically holding an item can challenge a fraudulent proof via a 3-minute Live Challenge, immediately flipping it to `disputed` (with a 24-hour owner counter-challenge window before automatic `revoked_by_challenge`).
* **Dual-Layer Open-Source Licensing:** Embeddable marketplace packages (`packages/sdk/`, `packages/widget/`, `public/embed.js`, `docs/`) are **MIT-licensed** so any marketplace can integrate `<sahfee-badge>` and offline verification freely; the Sahfee server application is **AGPL-3.0-only**.
* **Full Technical Reference:** See [docs/WIKI.md](./docs/WIKI.md) for the complete architecture, rationale, API surface, and Android parity guide.

---

## 3. UX Principles & Rules (Mandatory Implementation Guide)

All UI/UX development across Sahfee must strictly adhere to the following 24 principles:

1. **Error Prevention:** Prevent mistakes before they happen using validation, constraints, and smart defaults (e.g., disable camera capture if lighting is too low or phone is shaking violently).
2. **Tesler’s Law:** Move complexity from the user to the system through automation and intelligent workflows (e.g., passive background liveness checks, automatic Ed25519 signing, invisible JPEG metadata embedding).
3. **Visibility of System Status:** Always show users what the system is doing with clear feedback, live progress indicators, and visual timers.
4. **Undo Over Confirm:** Prefer reversible actions with undo banners over disruptive, excessive modal confirmation dialogs.
5. **Progressive Disclosure:** Show advanced details (SHA-256 digests, pHash fingerprints, Ed25519 key IDs, raw UTC timestamps) only when requested via a collapsed "Technical Proof" drawer.
6. **Hick’s Law:** Reduce unnecessary choices to speed up decision-making. Keep primary screens focused on a single key call-to-action (e.g., "Start Capture", "Accept Transfer").
7. **Working Memory Limits (4±1):** Users can only comfortably process a few meaningful chunks at once. Break complex verification steps into concise, bite-sized stages.
8. **Recognition Over Recall:** Design interfaces users recognize instantly instead of forcing them to remember credentials, codes, or instructions.
9. **Jakob’s Law:** Use familiar patterns users already understand from iOS/Android camera interfaces and e-commerce receipts.
10. **Consistency Beats Cleverness:** Predictable systems scale better than overly creative interfaces. Use standard button placements, navigation bars, and icon conventions.
11. **Gestalt Principles:** Group and style related elements consistently (e.g., keep item specs, seller credibility badges, and time stamps inside cohesive card surfaces).
12. **Minimize Context Switching:** Reduce unnecessary navigation and screen transitions during the capture and transfer flows.
13. **Keyboard-First UX:** Support shortcuts, keyboard navigation, and power-user workflows on desktop viewports.
14. **Speed Perception > Raw Speed:** Perceived responsiveness matters more than technical latency. Use instant optimistic UI updates and smooth transitions.
15. **Aesthetic-Usability Effect:** Beautiful, polished interfaces feel easier and more trustworthy to use—vital for an anti-fraud security platform.
16. **Peak-End Rule:** Users remember peak moments and how experiences end. Make the final verification moment feel celebratory and reassuring.
17. **Empty States Must Teach:** Every empty screen must clearly explain why there is no data and provide exactly one obvious next action.
18. **Overlay Depth Control:** Avoid nested drawers/modals that confuse navigation and user orientation. Never stack modals over modals.
19. **Accessibility First:** Ensure usability for keyboard, screen readers, and touch targets (minimum 44x44px hit areas, high contrast text).
20. **Auditability & Explainability:** Users should always know what happened, why it happened, and who authorized it.
21. **Automation Transparency:** Automated background actions (e.g., signing proofs, indexing perceptual hashes, saving frames) must be visible, understandable, and non-blocking.
22. **Information Hierarchy:** Users should instantly know what matters most on a screen through clear typographic scale and visual weight.
23. **Fitts’s Law:** Important actions (shutter buttons, claim buttons) must be large, reachable by thumb in the lower screen zone, and easy to interact with.
24. **“Complex Backend, Simple Frontend”:** Hide Ed25519 cryptography, JPEG metadata segments, and perceptual hash indexing behind a calm, reassuring, and guided user experience.

---

## 4. UI States Specification

Every screen in Sahfee must explicitly account for these 10 UI states:

1. **Empty State:** Explain why the screen is empty and provide one prominent call-to-action (e.g., *"No items verified yet. Tap 'Verify New Item' to create your first digital passport"*).
2. **Loading State:** Show the geometric shape of incoming content using animated skeleton placeholders—never a bare, frozen spinner.
3. **Error State:** Clearly explain what went wrong in non-technical language, clarify whether it is a client or system issue, and provide a single-tap remediation action (e.g., *"Camera connection lost. Tap to re-open camera"*).
4. **No Internet:** Never present a blank white screen. Cache previously loaded item passports in IndexedDB/LocalStorage and clearly banner: *"Offline: Showing cached proof"*.
5. **Slow Network:** Show real step-by-step progress bars (e.g., *"Step 2 of 3: Uploading verification frame (64%)..."*) rather than frozen loaders, offering low-bandwidth fallback if available.
6. **No Search Results:** Automatically correct common typos, suggest alternative keywords, and offer a direct action (e.g., *"Request a Sahfee proof from the seller"*).
7. **Permission Denied:** Explain precisely why the permission is essential (e.g., *"Camera access is required to capture live proof of physical possession"*) and provide a direct button or step-by-step guide to enable it in browser settings.
8. **Session Expired:** Automatically preserve unsubmitted capture frames or form inputs locally so zero progress is lost upon re-authenticating.
9. **Form Validation:** Highlight invalid fields inline directly at the point of input with clear, constructive guidance on how to fix it before submission.
10. **Success State:** Celebrate completion with reassuring visual cues (haptic vibration, checkmark animation, shareable link preview, and clear instructions on what to do next).
