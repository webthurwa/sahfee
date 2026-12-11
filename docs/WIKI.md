# Sahfee Living Architecture & Product Wiki

> **Brand:** **Sahfee** (100% open-source, GitHub-native distribution — never hardcode the retired `sahfee.tech` domain or `@sahfee.tech` emails)  
> **GitHub Home:** `https://github.com/webthurwa/sahfee` · GitHub Pages: `https://webthurwa.github.io/sahfee/` · GHCR Image: `ghcr.io/webthurwa/sahfee:latest`  
> **Audience:** Engineers, Product Designers, Community Contributors, and AI Coding Agents  
> **Companion Repositories (5-Repo Ecosystem):**
> - `../sahfee` (**Sahfee Core**, Next.js self-hosted live-anchor web app & photo verifier, REST API v1, `@sahfee/sdk`, `<sahfee-badge>`, GitHub Pages offline verifier & GHCR container)
> - `../sahfee-android` (**Sahfee-Android**, Kotlin + Jetpack Compose native live capture & verification app, distributed via GitHub Releases / F-Droid with configurable Server URL)
> - `../sahfee-ios` (**Sahfee-iOS**, Swift + SwiftUI + CryptoKit native live capture & verification app, configurable Server URL)
> - `../sahfee-web` (**Sahfee Static Portal / Docs**, exportable to GitHub Pages with `/security`, `/developers`, and blog content—no custom domain or paid email required)
> - `../sahfee-marketplace-demo` (**Kova Reference Storefront**, interactive marketplace demo—can run statically on GitHub Pages via browser WebCrypto or point at any self-hosted Sahfee instance)
> **Maintenance Rule:** Per `AGENTS.md` in **every** Sahfee repository, every architectural, security, API, UX, or copy change in **any of the 5 folders** (`sahfee`, `sahfee-android`, `sahfee-ios`, `sahfee-web`, `sahfee-marketplace-demo`) **must** update this Wiki and keep factual claims synchronized across all repos in the same task.

---

## 1. The "Why" — Product Mission & Design Philosophy

Peer-to-peer marketplaces (Facebook Marketplace, Craigslist, OfferUp, Jiji, WhatsApp groups, auto classifieds) suffer from three structural trust failures:
1. **Image Hijacking & Ghost Listings:** Scammers save photos from a legitimate listing and repost them cheaper to collect deposits.
2. **Unauthorized Brokers & Stale Ads:** Middlemen repost someone else’s car or property without authorization—or forget to take down listings after the owner already sold the item.
3. **Zero Provenance at Handover:** Buyers have no lightweight way to verify whether a photo was genuinely captured live with the physical item, whether the item was reported stolen, or whether ownership has legitimately transferred.

### Sahfee’s Core Design Tenets
* **Verify Physical Possession, Not Bureaucracy:** A Sahfee proof certifies *"Someone physically holding this object captured this frame at time T,"* backed by standard Ed25519 cryptography and 64-bit DCT perceptual hashing (`pHash`).
* **Zero Accounts, Zero PII, Zero Web3 Jargon:** Users never create an email/password account and never see words like *"wallet"*, *"seed phrase"*, *"gas"*, or *"NFT"*.
* **Clean Photos by Default:** Exported JPEGs look 100% clean (corner badge is opt-in) while invisibly embedding a `SAHFEE:v1:` Ed25519 receipt in the JPEG `COM` segment.
* **Respect Natural Mobile Behavior:** Do not force unnatural camera habits. Users take photos with their phone’s native camera and multi-select from their gallery—Sahfee adapts to that habit safely instead of fighting it.

---

## 2. Key Architectural Decisions & Trade-Offs (Why We Built It This Way)

### 2.1 Gallery Multi-Select + 1 Live Anchor Shot (Why NOT Multi-Shot Burst Capture or Pure First-to-Upload)
* **The Dilemma:** Sellers naturally take 5–8 photos with their phone’s normal camera and multi-select them from the gallery. However, an unattested gallery photo carries no reliable liveness proof—EXIF metadata is trivially forged, and a pure *"first-to-upload wins"* rule would let scammers download a real seller’s Facebook Marketplace photos and launder them into green Sahfee badges.
* **What We Deliberately Rejected:**
  * *Multi-Shot Burst Capture* inside a custom camera — rejected because it forces users out of how they normally use their phone cameras.
  * *Unattested Gallery-Only Green Badges* — rejected because it turns Sahfee into a scam-laundering tool.
* **The Chosen Architecture (`POST /api/v1/proofs/batch`):**
  1. Users multi-select **up to 8 existing photos** from their device gallery.
  2. Sahfee requires **one quick 2-second Live Anchor Shot** of the physical item in the live camera viewfinder (enforcing passive liveness + Moiré screen-glare checks).
  3. A zero-dependency **Visual Anchor Matcher** (`src/lib/vision/anchorMatcher.ts`) compares HSV color histograms, 4x4 spatial luminance layout, and gradient orientation histograms between the Live Anchor Shot and each gallery photo (and supports an optional production embedding hook `SAHFEE_VISION_EMBEDDING_URL`).
  4. Obvious mismatches (`< 30%`) are rejected; strong matches (`≥ 55%`) and detail angles (`30–54%`) are signed with Ed25519, indexed by `pHash`, and linked under the Live Anchor Master Proof (`proofTier: "live_anchored"`). Buyers always see the Live Anchor Shot right alongside the gallery thumbnails on `/p/[id]`.

### 2.2 Device-Loss Recovery Without User Accounts (HKDF + Passkey Sync + Printable Recovery Card)
* **The Dilemma:** Anonymous `localStorage` secrets vanish if a phone is lost, wiped, or browser data is cleared—permanently stranding proofs so owners cannot transfer, delete, or flag them stolen.
* **The Chosen Architecture (`src/lib/session/vaultCrypto.ts`, `/api/v1/vaults/*`):**
  * Each device maintains a 256-bit client-side **Master Recovery Key (`MK`)**.
  * Per-proof ownership secrets are derived deterministically via **HKDF-SHA256** (`HKDF(MK, "sahfee-owner-v1", secretSalt)`). Only the SHA-256 `ownerSecretHash` is sent to the server during proof creation—the server never sees the plaintext secret.
  * The passport keyring is encrypted client-side with **AES-256-GCM** using a key derived from `MK` and synced to `/api/v1/vaults/[vaultId]` under an opaque `vaultId`.
  * **Passkey / Android Credential Manager Sync:** On browsers supporting WebAuthn `prf` (and on Android via Credential Manager / EncryptedSharedPreferences), a synced Passkey wraps `MK` so switching phones restores every proof with Face ID / Fingerprint and zero PII.
  * **Printable Recovery Card:** Every user can print or save an offline Recovery Card (ISO-18004 QR code + grouped `SHF1-XXXX-...` code) that works across every browser and device even if cloud Passkeys are disabled.

### 2.3 True Privacy & Right-to-Erasure (Cascading Server Wipe + Hash-Only Mode)
* **The Dilemma:** Clearing local device storage only orphans server-hosted photos and search indexes. Meanwhile, some privacy-maximalist sellers never want their raw photos stored on third-party servers at all.
* **The Chosen Architecture:**
  * **Cascading Erasure (`POST /api/v1/proofs/erase`) & Firestore Delete Trigger (`functions/src/index.ts`):** Submitting locally held `{ proofId, ownerSecret }` pairs + optional `vaultAuthToken` permanently deletes: (1) hosted image binaries, (2) `ProofRecord` documents, (3) all 4 Pigeonhole `pHash` index chunks, (4) active `TransferClaim`s, (5) active `LiveChallenge`s and `AgentInvite`s, (6) linked gallery/agent child proofs, and (7) the encrypted vault blob. In Firebase deployments, an idempotent Cloud Functions v2 `onDocumentDeleted` trigger (`onProofDeleted`) also guarantees that **direct Firestore deletions** (via the Firebase Console, Admin scripts, or TTL) automatically wipe `sahfee-images/{proofId}.{jpg,png,webp}`, fallback `{prefix}_proof_images/{proofId}` docs, and any orphaned claims, challenges, agent invites, or child proofs.
  * **Transfer Integrity Guardrail:** Once a proof has been transferred to a buyer, the former seller’s secret is rotated out and can never delete the buyer’s proof; instead, their former display label in `transferHistory` is scrubbed to `"Former Owner"` via `priorOwnerHashes`.
  * **Cache Hygiene & Orphan Blocking:** Image serving (`GET /api/v1/proofs/[id]/image`) verifies that the backing `ProofRecord` still exists (and has `imageStored !== false`) before serving bytes, and uses `Cache-Control: public, max-age=300, must-revalidate` instead of 1-year `immutable` so deleted images cannot be served from Storage orphans and expire rapidly from caches.
  * **Zero Photo Storage by Default (`privacyMode: "hash_only"` across all clients):** Following an Apple-style privacy-by-design principle (privacy as the default rather than a user-facing toggle), `POST /api/v1/proofs` and `POST /api/v1/proofs/batch` default to `"hash_only"`, and Web, Android, and Marketplace Demo clients never expose a privacy toggle. Sahfee verifies live liveness and gallery-to-anchor visual consistency in memory, embeds the invisible `SAHFEE:v1:` Ed25519 receipt into the clean JPEG returned to the user, indexes the irreversible 64-bit `pHash`, and **immediately discards raw image bytes (`imageStored: false`)**. On `/p/[id]`, an inline 1-tap photo checker (`ProofPhotoCheck`) lets buyers confirm a listing screenshot matches that exact proof/bundle without Sahfee hosting images (preventing link bait-and-switch). Legacy proofs that already have `imageUrl` remain renderable for backward compatibility.

### 2.4 Automated Live Challenge Override (`disputed` & `revoked_by_challenge`)
* **The Dilemma:** What if a scammer somehow claims a photo of an item they do not physically own? Manual human moderation does not scale and cannot reliably verify anonymous users.
* **The Chosen Architecture (`/api/v1/proofs/[id]/challenge/*`):**
  1. Anyone physically holding the item taps **"I Physically Have This Item — Challenge Ownership"** and receives a 3-minute expiring **Live Challenge** (nonce code + randomized angle prompt).
  2. Submitting a passing live camera capture (passive liveness `≥ 85`, no screen glare, visual object consistency verified—plus optional higher-resolution Forensic Originality check via pure-JS JPEG/PNG header parsing) immediately flips the challenged proof to **`status: "disputed"`**, locks transfers, and shows an amber/red warning to all buyers.
  3. The original holder has a **24-hour Counter-Challenge window** to prove live physical custody. If they were a scammer without the physical item, they cannot complete it, and the proof automatically transitions to **`revoked_by_challenge`** while the challenger’s live proof stands active.

### 2.5 Master Proof + Authorized Agent Delegation (Multi-Broker Cars & Real Estate)
* **The Dilemma:** Car and property owners routinely market an item themselves *and* authorize 2–3 brokers/agents. Two real problems emerge:
  1. If brokers reuse the owner’s verified photos, buyer checks trigger false **"Possible Stolen Listing Photo"** warnings because the broker’s handle doesn’t match `ownerLabel`.
  2. If brokers shoot their own live photos independently, selling the car leaves the other brokers’ proofs green and active as ghost listings.
* **The Chosen Architecture (`/api/v1/proofs/[id]/agents/*` & `/api/v1/agents/[token]/*`):**
  * The owner creates **one Master Proof** and authorizes named agents/brokers (default 14 days, max 60 days), generating a scoped **Agent Link** (`/agent/[token]`).
  * **Broker Transparency:** When a buyer verifies a screenshot on an active authorized agent’s listing, `verifyInput()` checks both `ownerLabel` and active `authorizedAgents[]`, returning: *"Verified Authorized Agent (@agent) on behalf of verified owner (@owner)"*.
  * **Linked Agent Live Photos:** If permitted (`canAttachOwnPhotos: true`), an agent can attach their own live photos via the Sahfee Android app using their Agent Authorization Token (`POST /api/v1/agents/[token]/photos`) linked via `parentProofId`.
  * **Automatic Sale Kill-Switch:** The instant the owner completes a transfer (`redeemTransferClaim`), revokes an agent, or reports the item stolen, **every linked agent authorization and agent-captured child proof automatically closes**—eliminating ghost listings across all brokers simultaneously.

### 2.6 Tiered Live Anchor Capture: Instant Web Capture + Native Android & iOS Apps (Why Both Exist)
* **The Dilemma:** Native mobile apps provide the strongest camera pipeline isolation against desktop virtual webcams (OBS/extensions) and OS Share Sheet integration, *but* Google Play's mandatory 14-day closed testing rule (and App Store review timelines) creates an install barrier for immediate live demos, first-time sellers, and desktop/iOS users.
* **The Chosen Architecture (`Permissions-Policy: camera=(self)`):**
  * **Instant Web Live Anchor Capture (`/capture`):** Full browser live anchor capture (`CameraStudio`, `PassiveLivenessAnalyzer` motion + Moiré screen-glare checks, Gallery Multi-Select + 1 Live Anchor Shot, `LiveChallengeModal`, and `/agent/[token]`) works on any self-hosted Sahfee origin so anyone on desktop or mobile Safari/Chrome can capture and verify proofs immediately with zero install. Camera permissions are scoped strictly to `camera=(self)` (keeping `microphone=(), geolocation=()` locked) and never requested on verification pages (`/verify`, `/p/[id]`).
  * **Universal Cross-Device QR Handoff (`POST /api/v1/sessions` + `/session/[id]`):** `createCaptureSession` returns both a universal mobile-web `handoffUrl` (`${origin}/session/[id]`) and a native `deepLinkUrl` (`sahfee://session?id=...&api=...`). Marketplaces (including Kova) encode `handoffUrl` in the QR code so **any iPhone or Android phone camera** opens Sahfee's browser Live Anchor viewfinder immediately (with an optional 1-tap link to open natively in Sahfee-Android), flipping the desktop marketplace listing to **Verified Physical Possession ✓** in real time without re-uploading.
  * **Hardware-Hardened Native Apps (`../sahfee-android` & `../sahfee-ios`):** Native Kotlin and Swift apps provide hardware camera pipeline isolation, OS Share Sheet ("Protect with Sahfee" / "Check with Sahfee"), and Keystore/Keychain HKDF vaults, connecting to any user-configured self-hosted Sahfee server URL.

### 2.7 100% GitHub-Native Open-Source Distribution (Zero Domain, Zero Paid Email, Zero Central Server)
* **The Dilemma:** Maintaining a paid custom domain (`sahfee.tech`), custom email mailboxes, and a centrally funded SaaS server creates recurring operating costs and—worse—a severe **domain-expiry hijacking risk** if an expired domain is later acquired by an attacker who serves spoofed `/.well-known/sahfee-keys.json` keys or malicious API responses to old clients.
* **The Chosen Architecture (Path A — Pure GitHub + Self-Hosted Commons):**
  * **Zero Hardcoded Expiring Domains:** `getIssuerOrigin()`, `src/app/layout.tsx`, `PassportList`, `/session/[id]`, and `@sahfee/sdk` never default to `sahfee.tech` (falling back safely to `NEXT_PUBLIC_SAHFEE_ORIGIN`, `window.location.origin`, or `http://localhost:3000`). `<sahfee-badge>` (`packages/widget/src/sahfee-badge.js` & `public/embed.js`) derives its default `api-base` dynamically from `document.currentScript.src`'s origin (or `window.location.origin`). A regression guard in `scripts/test-architecture.mjs` blocks `sahfee.tech` from re-entering `src/`, `packages/`, or `public/`.
  * **GitHub Pages Static Portal (`.github/workflows/pages.yml` → `https://webthurwa.github.io/sahfee/`):** Automatically deploys `docs/pages/index.html` (100% browser-only offline Ed25519 JPEG verifier with a 1-click WebCrypto sample proof generator), `sdk.js` (`packages/sdk/src/index.js`), `embed.js` (`public/embed.js`), and `openapi.yaml` (`docs/openapi.yaml`) at \$0 forever.
  * **GitHub Container Registry (`.github/workflows/docker.yml` → `ghcr.io/webthurwa/sahfee:latest`):** Automatically builds and pushes multi-arch (`linux/amd64`, `linux/arm64`) Docker images on every push to `main` and semver tag so any marketplace, cooperative, or developer can self-host a sovereign Sahfee server in one command (`docker run` or `docker compose up`).
  * **GitHub-Only Support & Security:** Vulnerability disclosures route through GitHub Private Security Advisories (`SECURITY.md`); discussions, issues, and commercial licensing inquiries route through `https://github.com/webthurwa/sahfee`—zero custom email required.
  * **Preserved Dual-Layer Open-Source Licenses:** Server application remains **AGPL-3.0-only**; `packages/sdk/`, `packages/widget/`, `public/embed.js`, and `docs/` remain **MIT**.

---

## 3. System Architecture ("The How")

### 3.1 Cryptography & Offline Verification (`SAHFEE:v1`)
* **Signing Algorithm:** Ed25519 (`node:crypto` server-side, WebCrypto in `@sahfee/sdk`, BouncyCastle / Android 13+ JCA in Sahfee-Android, Apple `CryptoKit` in Sahfee-iOS).
* **Public Key Discovery:** `GET /.well-known/sahfee-keys.json` (JWKS).
* **Canonical Manifest:** Fixed 9-field alphabetical JSON (`capturedAt`, `issuer`, `itemTitle`, `keyId`, `livenessScore`, `pHash`, `proofId`, `sha256`, `version: "1"`). **Never alter these 9 fields** without introducing a new protocol version so offline SDK verifiers never break.
* **Invisible JPEG Embedding:** Written as a JPEG `COM` (`0xFF 0xFE`) segment prefixed with `SAHFEE:v1:`.
* **Perceptual Hashing (`pHash`):** 32x32 grayscale downsample → 8x8 low-frequency DCT → 64-bit binary fingerprint indexed across 4×16-bit Pigeonhole buckets for sub-millisecond lookups (creation duplicate rejection: Hamming `≤ 2`; verification match: Hamming `≤ 14`).

### 3.2 REST API v1 Surface (Shared by Web, Sahfee-Android & Sahfee-iOS)

| Endpoint | Purpose | Auth |
| :--- | :--- | :--- |
| `GET /api/v1` | Machine-readable API discovery index | Public |
| `GET /.well-known/sahfee-keys.json` | Ed25519 JWKS public keys for offline verification | Public |
| `POST /api/v1/proofs` | Create single live proof (supports `privacyMode: "hash_only"` & client HKDF `ownerSecretHash`) | Public |
| `POST /api/v1/proofs/batch` | Create Live-Anchored Gallery Batch (1 Live Anchor + 1–8 gallery photos) | Public |
| `POST /api/v1/proofs/erase` | Cascading server erasure of owned proofs, images, pHash chunks, claims, challenges, agents & vault | Per-proof `ownerSecret` / `vaultAuthToken` |
| `GET /api/v1/proofs/[id]` | Inspect public proof + bundle children (auto-syncs expired disputes & agent windows) | Public |
| `GET /api/v1/proofs/[id]/image` | Serve self-verifying JPEG/PNG/WebP (`Cache-Control: max-age=300, must-revalidate`) | Public |
| `PATCH /api/v1/proofs/[id]` | Report item stolen (cascades to child proofs & closes agent links) | `ownerSecret` |
| `DELETE /api/v1/proofs/[id]` | Cascading single-proof delete | `x-sahfee-owner-secret` |
| `POST /api/v1/verify` | Verify uploaded photo (embedded Ed25519 → pHash), raw pHash, or text/URL query (resolves Master Proofs & Authorized Agents) | Public |
| `POST /api/v1/proofs/[id]/transfer` | Create in-person QR or 6-digit PIN delivery handover claim | `ownerSecret` |
| `GET/POST/DELETE /api/v1/claims/[token]` | Inspect, redeem (triggers Automatic Agent Sale Kill-Switch + supports HKDF `newOwnerSecretHash`), or cancel claim | Public / Buyer PIN / `ownerSecret` |
| `POST /api/v1/proofs/[id]/challenge` | Start a 3-minute Live Challenge (`dispute` or `counter_dispute`) | Public |
| `POST /api/v1/proofs/[id]/challenge/[challengeId]/submit` | Submit live counter-proof + optional high-res forensic original → flips target to `disputed` | Unexpired challenge + Live Capture |
| `POST /api/v1/proofs/[id]/challenge/[challengeId]/counter` | Owner proves live custody within 24h to clear dispute | `ownerSecret` + Live Capture |
| `POST /api/v1/proofs/[id]/agents` | Authorize broker/agent under Master Proof (1–60 days, default 14) | `ownerSecret` |
| `DELETE /api/v1/proofs/[id]/agents/[agentId]` | Revoke agent & close agent-attached child proofs | `ownerSecret` |
| `GET /api/v1/agents/[token]` | Load Authorized Agent Portal context | Agent Invite Token |
| `POST /api/v1/agents/[token]/photos` | Attach agent’s own live photo linked to Master Proof | Active Agent Invite Token |
| `POST /api/v1/vaults/challenge` | Issue WebAuthn Passkey challenge + PRF salt | Public |
| `GET/PUT/DELETE /api/v1/vaults/[vaultId]` | Fetch, upsert, or delete opaque AES-256-GCM encrypted keyring blob | `x-sahfee-vault-token` (PUT/DELETE) |
| `POST /api/v1/sessions` | Create ephemeral Cross-Device Desktop-to-Phone QR Handoff session (stores pHash fingerprints only, zero raw photos) | Public |
| `GET /api/v1/sessions/[id]` | Poll desktop QR handoff status (`pending` / `completed` / `expired`) | Public |
| `POST /api/v1/sessions/[id]/complete` | Complete desktop QR handoff from any mobile browser (`/session/[id]`), inline demo webcam, or Sahfee Android app with 1 Live Anchor shot | Live Anchor Capture |

### 3.3 Storage Layer Parity
All persistence routes through `ProofStorageAdapter` ([src/lib/storage/types.ts](../src/lib/storage/types.ts)):
* **Local Adapter ([localAdapter.ts](../src/lib/storage/localAdapter.ts)):** Zero-config default for local dev & self-hosted Docker (`.sahfee-data/store.json` + `.sahfee-data/images/` + in-memory 4×16-bit Pigeonhole index).
* **Firebase Adapter ([firebaseAdapter.ts](../src/lib/storage/firebaseAdapter.ts)) & Cloud Function Cleanup ([functions/src/index.ts](../functions/src/index.ts)):** Production Cloud Firestore (`{prefix}_proofs`, `{prefix}_claims`, `{prefix}_vaults`, `{prefix}_challenges`, `{prefix}_agent_invites`) + Cloud Storage (`sahfee-images/{proofId}.{ext}`). The companion `onProofDeleted` Cloud Function v2 trigger (configured in [firebase.json](../firebase.json) with zero hardcoded project IDs) listens on `{prefix}_proofs/{proofId}` deletions so manual Console/Admin deletes also purge Storage binaries and linked documents. Deploy via `npx firebase-tools deploy --only functions --project <PROJECT_ID>`.

### 3.4 Companion Android App (`../sahfee-android`)
**Sahfee-Android** mirrors these exact capabilities natively in Kotlin + Jetpack Compose as a dual-purpose mobile tool (**Protect Photos** for sellers + **Check Photo** for buyers, complementing zero-install web verification on any self-hosted Sahfee instance):
* **Dual-Mode Home Screen (`MainActivity`) & Shared Verification (`SahfeeVerificationComponents.kt`):** Top segmented switcher toggles cleanly between **Protect Photos** (Gallery Multi-Select + 1 Live Anchor Shot + Protected Photos vault) and **Check Photo** (in-app single-photo picker via `PickVisualMedia`, link/proof-ID lookup, optional seller handle check for stolen listings & Authorized Agents, offline Ed25519 verification, and Live Challenge Override—reusing the exact `VerificationRunner` and verdict UI shared with `ShareSheetActivity`).
* **Gallery Multi-Select + 1 Live Anchor Shot (Zero Photo Storage):** Uses Android’s native `PickMultipleVisualMedia(8)` photo picker or Android Share Sheet (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`) followed by `TakePicture` live camera capture, computing on-device `PerceptualHash` + `VisualDescriptor` and calling `POST /api/v1/proofs/batch` with `privacyMode = "hash_only"`. To minimize seller friction, there is no item-name prompt and no privacy toggle (always private by design), and consumer copy avoids technical jargon (`pHash`, `Ed25519`, `Firestore`/`Storage`)—tucking proof IDs and links behind progressive disclosure.
* **Android Share Sheet Receiver (`ShareSheetActivity`):** Exposes **Check with Sahfee** (`ShareCheckAlias`) and **Protect with Sahfee** (`ShareProtectAlias`) directly from WhatsApp, Gallery, Chrome, and marketplace apps.
* **Single-Action Zero-Clutter Sharing:** After protection in both `MainActivity` and `ShareSheetActivity`, the single primary CTA is **Share Verified Photos** (sharing self-verifying JPEGs directly from app cache via `FileProvider` `ACTION_SEND_MULTIPLE` with zero duplicate Gallery files).
* **HKDF Master Key + Encrypted Vault Sync + Recovery Code:** Pure JCA (`HmacSHA256` HKDF + `AES/GCM/NoPadding`) stored in Android Keystore-backed `EncryptedSharedPreferences`, syncing transparently with `/api/v1/vaults/[vaultId]` using the identical `SHF1-XXXX-...` Recovery Code format so Android and Web passports interoperate seamlessly.
* **Cascading "Delete All My Data":** Built into Android Settings (`POST /api/v1/proofs/erase` + local Keystore wipe).
* **Disputed Verdicts, Live Challenge & Authorized Agent Management:** Supported directly in `SahfeeApiClient.kt` and both the in-app and Share Sheet Android UIs.
* **Cross-Device Desktop QR Handoff (`sahfee://session`):** Registered via `MainActivity` deep link (`android:launchMode="singleTop"`) plus manual session code entry (`ses_...`), fetching `GET /api/v1/sessions/[id]`, capturing 1 live anchor shot, and completing `POST /api/v1/sessions/[id]/complete` so desktop marketplace uploads flip to verified in real time (cleartext `http://` deep-link API overrides are gated to `BuildConfig.DEBUG`).
* **Google Play Packaging & Versioning (`version.properties`, API 36):** Targets Android 16 (`compileSdk = 36`, `targetSdk = 36`, `minSdk = 26`) with edge-to-edge system bar handling, adaptive/monochrome launcher icons, production HTTPS-only transport (`usesCleartextTraffic="false"` in `main`, debug-only override in `src/debug/AndroidManifest.xml`), R8 keep rules for both `data` and `crypto` `@Serializable` models, release upload-keystore wiring (`keystore.properties` / CI env vars), and SemVer-derived monotonic `versionCode` (`MAJOR * 1_000_000 + MINOR * 10_000 + PATCH * 100 + BUILD`; `0.x.y` for Internal/Closed Testing, `1.0.0` for Public Production).

### 3.5 Companion iOS App (`../sahfee-ios`)
**Sahfee-iOS** mirrors these exact capabilities natively in Swift + SwiftUI with zero third-party dependencies (`CryptoKit`, `Security` Keychain, `PhotosUI`, `ImageIO`, `CoreGraphics`):
* **Shared `SahfeeCore` Swift Package (`Packages/SahfeeCore`):** Shared by both the main `Sahfee` app and `SahfeeShareExtension`, providing bit-for-bit compatible 64-bit DCT `PerceptualHash`, `SAHFEE:v1:` JPEG `COM` extraction + 9-field alphabetical canonicalization (`JpegProofExtractor`), offline `CryptoKit` Ed25519 verification (`Ed25519Verifier`), `VisualDescriptorExtractor`, `SahfeeApiClient`, and RFC 5869 `HKDF<SHA256>` + `AES.GCM` (`ciphertext || 16-byte tag`) `VaultCrypto` with `SHF1-...` Recovery Codes.
* **Photos Multi-Select + 1 Live Anchor Shot (Zero Photo Storage):** Uses iOS’s native `PhotosPicker(maxSelectionCount: 8)` or the iOS Share Extension (handing off via App Group `PendingShareBridge` + `sahfee://protect`) followed by native `UIImagePickerController` camera capture, calling `POST /api/v1/proofs/batch` with `privacyMode = "hash_only"`.
* **Single-Action Zero-Clutter Sharing:** Shares clean self-verifying JPEGs directly from temporary cache via `UIActivityViewController` without duplicating Photos Library files.
* **iOS Share Extension (`SahfeeShareExtension`):** Runs offline Ed25519 + live registry checks inline inside the Share Sheet and hands off up to 8 photos to the main app for the 1 Live Anchor Shot.
* **Keychain Vault, Courier Handover, Live Challenge, Authorized Agents & Cascading Erasure:** Full parity with Web and Sahfee-Android (`POST /api/v1/proofs/erase` cleanly separated from local device clearing).

### 3.6 Static GitHub Pages Portals & Companion Repos (`../sahfee-web`, `../sahfee-marketplace-demo`, `../sahfee-android`)
* **`../sahfee-web` (MIT, GitHub Pages → `https://webthurwa.github.io/sahfee-web/`):** Exported statically (`output: "export"`, `trailingSlash: true`, `NEXT_PUBLIC_BASE_PATH` support) via `.github/workflows/pages.yml` with zero Firebase/API runtime and zero `sahfee.tech` or `@sahfee.tech` references. `EnterpriseLeadForm` opens pre-filled GitHub issues, and all static routes (`/blog`, `/blog/[slug]`, OG images, `/rss.xml`, `/feed.json`, `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `/robots.txt`) pre-render cleanly into `out/`.
* **`../sahfee-marketplace-demo` (Kova — MIT, GitHub Pages → `https://webthurwa.github.io/sahfee-marketplace-demo/`):** Exported statically (`output: "export"`) via `.github/workflows/pages.yml` and powered 100% client-side by `src/lib/sahfee/browserClient.ts` (WebCrypto Ed25519 signing, invisible `SAHFEE:v1:` JPEG `COM` embedding, 64-bit DCT pHash scammer-screenshot interception, QR/6-digit courier PIN handovers, stolen flagging, and live API wire trace inspector—zero backend required).
* **`../sahfee-android` (MIT, GitHub Releases APKs):** Removed all hardcoded `sahfee.tech` / `app.sahfee.tech` defaults (`DEFAULT_SAHFEE_API_URL` defaults to empty unless overridden at build time). Added a first-launch **Connect Your Self-Hosted Sahfee Server** banner, inline URL validation, and a live **Test Server Connection** (`/.well-known/sahfee-keys.json`) check in Settings, plus `.github/workflows/release-apk.yml` to build and publish signed/unsigned APKs and `SHA256SUMS.txt` automatically to GitHub Releases on `v*.*.*` tags.
* **`../sahfee-ios`:** Remaining companion repo to remove any hardcoded `sahfee.tech` defaults and expose a user-configurable Server URL setting when opened.

---

## 4. Wiki Update Checklist (For Humans & AI Agents Across All 5 Repos)

Before finishing any feature, refactor, copy update, or architectural change in **any** of `sahfee`, `sahfee-android`, `sahfee-ios`, `sahfee-web`, or `sahfee-marketplace-demo`, check:
1. **Protocol & API Parity:** Did we add, remove, or change an API endpoint, request/response field, verdict name, proof status, or cryptographic primitive? → Update **Section 3**, [docs/openapi.yaml](./openapi.yaml), `../sahfee-web` (`/developers`, `/security`, blog snippets), and `../sahfee-marketplace-demo` (`serverBridge.ts`, `fallbackEngine.ts`, `IntegrationInspectorDrawer.tsx`).
2. **Product & Security Trade-Offs:** Did we introduce a new UX trade-off or security invariant (such as native-only capture or zero photo storage)? → Record the **"Why"** in **Section 2** and audit `../sahfee-web` (`/security`, `/pricing`, `/enterprise`, FAQs, blog posts) so public copy never drifts from actual behavior.
3. **Cross-Platform Client Sync:** Does the change affect `sahfee-android`, `sahfee-ios`, `sahfee-web`, or `sahfee-marketplace-demo`? → Sync models, API clients, deep links, headers, and UI across the affected sibling repositories in the same task.
