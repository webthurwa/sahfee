# Sahfee

**Stop peer-to-peer marketplace photo scams in 5 seconds.**

Sahfee is a 100% open-source, self-hostable live photo authenticity, automatic stolen-photo blocking, and ownership handover layer for peer-to-peer marketplaces (Facebook Marketplace, Craigslist, OfferUp, regional classifieds, and custom resale platforms).

No crypto wallets. No NFTs. No central SaaS lock-in. No ugly watermarks or fakeable photo stickers.

> **GitHub Pages Offline Verifier & Spec:** Try the 100% browser-side Ed25519 JPEG verifier, OpenAPI 3.1 spec, and `embed.js` CDN at **[webthurwa.github.io/sahfee](https://webthurwa.github.io/sahfee/)**.

---

## Why Sahfee?

Scammers steal real listing photos, repost them at a lower price, and disappear with buyer deposits—or Photoshop fake "Verified" badges onto stolen pictures. Sahfee stops image hijacking with lightweight, standard web primitives:

1. **100% Clean Self-Verifying Photos (Ed25519 + Invisible JPEG Metadata)**
   When a seller captures a live anchor photo in a self-hosted **Sahfee web app** (`/capture`) or the **Sahfee Android / iOS apps**, Sahfee signs a compact proof manifest with **Ed25519** and embeds it invisibly inside the JPEG `COM` segment (`SAHFEE:v1:`). Listing photos stay completely clean—**Sahfee never stamps badges or watermarks onto photos**, so scammers cannot Photoshop a fake sticker and buyers always verify proofs directly.
2. **Automatic Upload-Time Perceptual Hash Blocking (64-bit DCT pHash)**
   At capture time, Sahfee indexes a tiny **8-byte one-way visual fingerprint** (64-bit DCT pHash) in a 4×16-bit Pigeonhole index. Even when a marketplace strips EXIF metadata or a scammer screenshots and crops a photo, `POST /api/v1/verify` catches and blocks stolen, `in_transit`, or `reported_stolen` images in milliseconds before any buyer sees the fake listing.
3. **In-Person & Third-Party Courier Handovers (`in_transit` Lock + 6-Digit Delivery PIN)**
   - **In-Person Pickup (`mode: "in_person"`):** Single-use expiring QR code & claim link (`/claim/[token]`) to hand over verified ownership at meetup.
   - **Third-Party Courier Delivery (`mode: "delivery"`, `requirePin: true`):** Immediately locks the proof to **`in_transit`** (blocking double-selling while on the road) and generates a CSPRNG **6-digit buyer delivery PIN** (`crypto.randomInt`). Sahfee stores only a per-token salted SHA-256 hash verified in constant time (`crypto.timingSafeEqual`) with a hard **5-attempt lockout**—working with any local courier or rider with zero courier API integration.
   - **Shipped Marketplace Auto-Release (`mode: "delivery"`, `requirePin: false`):** Locks the item `in_transit` at dispatch; once the carrier webhook confirms delivery and escrow clears, the marketplace backend calls `POST /api/v1/claims/[token]` automatically.
   - **Returned / Undelivered Rollback (`DELETE /api/v1/claims/[token]`):** Cancels an undelivered `in_transit` transfer (owner-authorized) and unlocks the proof cleanly back to `verified`.
4. **Zero-Install Web Capture, QR Handoff & Sub-Second Verification**
   - `/capture` — Instant Web Live Anchor Capture (anchor up to 8 gallery photos with 1 live shot; `Permissions-Policy: camera=(self)`).
   - `/session/[id]` — Cross-Device QR Handoff landing page so any iPhone or Android browser can complete a desktop marketplace live anchor shot.
   - `/verify` — Paste (`⌘V`), drop, or link-check any marketplace screenshot directly with zero camera prompts.
   - `/p/[id]` — Clean proof verdict + inline screenshot verification + Open Graph link preview.
   - `/claim/[token]` — Redeem an in-person QR pickup or confirm a 6-digit courier delivery handover.

---

## 30-Second Quickstart (Zero Config)

### Option 1: Pre-built Docker Image (GitHub Container Registry)

```bash
docker run -d --name sahfee \
  -p 3000:3000 \
  -e NEXT_PUBLIC_SAHFEE_ORIGIN=http://localhost:3000 \
  -v sahfee_data:/app/.sahfee-data \
  ghcr.io/webthurwa/sahfee:latest
```

### Option 2: Run From Source

Works out of the box with **no external database, cloud account, domain, or API keys**:

```bash
git clone https://github.com/webthurwa/sahfee.git sahfee
cd sahfee
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first boot, Sahfee automatically generates a local Ed25519 keypair and persists proof metadata & pHash indexes in `.sahfee-data/`.

---

## Integrate Into Any Marketplace

### 1. Automatic Upload-Time Scam Gate (REST API v1)

Screen every uploaded listing photo against your self-hosted Sahfee server before publishing to automatically block stolen screenshots, `in_transit` items, or `reported_stolen` gear:

```js
const SAHFEE_URL = "https://your-sahfee-server.example.com";

const res = await fetch(`${SAHFEE_URL}/api/v1/verify`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    imageDataUrl,
    claimedSeller: currentUser.handle,
  }),
});

const { verdict, match } = await res.json();
if (
  verdict === "stolen_or_reused" ||
  verdict === "reported_stolen" ||
  verdict === "in_transit"
) {
  return Response.json({ error: "Listing photo blocked", verdict, match }, { status: 403 });
}
```

### 2. Offline Cryptographic Verification (`@sahfee/sdk` — MIT)

Verify any Sahfee proof offline using standard WebCrypto `Ed25519` and cached public keys from `/.well-known/sahfee-keys.json` (keeps working in ~2 ms even during upstream outages):

```js
import { SahfeeClient, verifyProofOffline, extractProofFromJpeg } from "@sahfee/sdk";

const client = new SahfeeClient({ baseUrl: "https://your-sahfee-server.example.com" });
const { keys } = await client.fetchPublicKeys();
const proof = await client.getProof("shf_abc12345");

const isValid = await verifyProofOffline(proof.signedProof, keys[0]);
console.log("Ed25519 signature valid:", isValid);
```

### 3. Optional Tap-to-Verify Control (`@sahfee/widget` — MIT)

Render a clickable tap-to-verify control **outside the photo frame** (never stamp visual badges onto listing images). Serve `embed.js` directly from your self-hosted server, or load the script from GitHub Pages with `api-base`:

```html
<!-- Self-hosted (auto-detects api-base from the script origin) -->
<script src="https://your-sahfee-server.example.com/embed.js" defer></script>
<sahfee-badge proof-id="shf_abc12345"></sahfee-badge>

<!-- Or load from GitHub Pages and point api-base at your instance -->
<script src="https://webthurwa.github.io/sahfee/embed.js" defer></script>
<sahfee-badge proof-id="shf_abc12345" api-base="https://your-sahfee-server.example.com" theme="light"></sahfee-badge>
```

### 4. REST API v1

See the complete OpenAPI 3.1 spec in [`docs/openapi.yaml`](./docs/openapi.yaml) (also hosted at [webthurwa.github.io/sahfee/openapi.yaml](https://webthurwa.github.io/sahfee/openapi.yaml)) or hit `GET /api/v1` for machine-readable discovery:

| Endpoint | Purpose |
| :--- | :--- |
| `POST /api/v1/proofs` | Create & Ed25519-sign a verified live photo proof |
| `POST /api/v1/proofs/batch` | Anchor up to 8 gallery photos with 1 live capture shot |
| `GET /api/v1/proofs/[id]` | Fetch public proof metadata & status (`verified` / `in_transit` / `transferred` / `disputed` / `revoked_by_challenge` / `reported_stolen`) |
| `GET /api/v1/proofs/[id]/image` | Serve clean self-verifying JPEG image (when hosted) |
| `PATCH /api/v1/proofs/[id]` | Report an item stolen (`ownerSecret` required) |
| `POST /api/v1/proofs/erase` | Cascading server erasure of owned proofs, pHash chunks, claims & vault |
| `POST /api/v1/proofs/[id]/transfer` | Start an in-person QR handover or `in_transit` courier delivery (optional 6-digit CSPRNG buyer PIN) |
| `GET /api/v1/claims/[token]` | Inspect a pending transfer offer (never exposes `deliveryPinHash`) |
| `POST /api/v1/claims/[token]` | Redeem handover via in-person QR, 6-digit buyer delivery PIN (5-attempt lockout), or carrier delivery webhook |
| `DELETE /api/v1/claims/[token]` | Cancel an undelivered `in_transit` transfer and unlock proof back to `verified` (`ownerSecret` required) |
| `POST /api/v1/verify` | Verify photo (embedded Ed25519 + 64-bit pHash fallback) or proof link |
| `GET /.well-known/sahfee-keys.json` | Public Ed25519 JWKS for offline verification |

---

## Self-Hosting With Docker Compose

```bash
cp .env.example .env
# Generate a production Ed25519 private key:
# openssl genpkey -algorithm ED25519 | base64 | tr -d '\n'
docker compose up -d --build
```

Proof metadata and pHash indexes persist in the mounted `sahfee_data` volume (`/app/.sahfee-data`).

### Pluggable Storage Adapters

Sahfee separates storage behind `ProofStorageAdapter` ([`src/lib/storage/types.ts`](./src/lib/storage/types.ts)):
- **`local`** *(default)* — Zero-config atomic JSON + disk storage + in-memory 4×16-bit Pigeonhole pHash index.
- **`firebase`** *(optional)* — Cloud Firestore + Cloud Storage adapter (`SAHFEE_STORAGE_DRIVER=firebase`) with cascading cleanup function (`functions/src/index.ts`).
- Community adapters welcome for **PostgreSQL / pgvector**, **SQLite**, **S3 / Cloudflare R2**, and **Redis**.

---

## Development & Verification

```bash
npm run lint       # ESLint check
npm run typecheck  # Strict TypeScript check
npm test           # Cryptography, JPEG metadata, QR, SDK & API suite
npm run build      # Production Next.js build
```

---

## Security & Community

- **Vulnerability Reports:** Use [GitHub Private Security Advisories](https://github.com/webthurwa/sahfee/security/advisories) (see [`SECURITY.md`](./SECURITY.md)).
- **Bugs, Ideas & Contributions:** Open an issue or pull request on [GitHub](https://github.com/webthurwa/sahfee) (see [`CONTRIBUTING.md`](./CONTRIBUTING.md)).

---

## Licensing

Sahfee uses a dual-layer open-source license designed for effortless marketplace adoption and sustainable open-source development:

- **Embeddable SDK, Widget & Spec (`packages/sdk/`, `packages/widget/`, `public/embed.js`, `docs/`)**: **MIT License** — use freely inside any open-source or proprietary marketplace.
- **Sahfee Server Application**: **GNU AGPLv3 (`AGPL-3.0-only`)** — free to inspect, modify, and self-host; modifications served over a network must remain open source.
- **Enterprise / On-Premise**: Reach the maintainers via [GitHub](https://github.com/webthurwa/sahfee) for commercial licensing inquiries.

See [`LICENSE`](./LICENSE) for details.
