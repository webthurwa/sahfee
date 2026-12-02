# Sahfee

**Stop peer-to-peer marketplace photo scams in 5 seconds.**

Sahfee is an open-source live photo authenticity and anti-scam verification layer for peer-to-peer marketplaces (Facebook Marketplace, Craigslist, OfferUp, regional classifieds, and custom resale platforms).

No crypto wallets. No NFTs. No ugly forced watermarks.

---

## Why Sahfee?

Scammers steal real listing photos, repost them at a lower price, and disappear with buyer deposits. Sahfee stops image hijacking with two lightweight, standard web primitives:

1. **Self-Verifying Clean Photos (Ed25519 + Invisible JPEG Metadata)**
   When a seller snaps a live photo, Sahfee signs a compact proof manifest with **Ed25519** and embeds it invisibly inside the JPEG metadata (`SAHFEE:v1:`). Exported listing photos stay completely clean by default (with an optional corner-badge toggle).
2. **Perceptual Hash Armor (64-bit DCT pHash)**
   Even when a marketplace strips EXIF metadata or a scammer screenshots and crops the photo, Sahfee matches the 64-bit perceptual fingerprint in milliseconds—alerting buyers if the photo belongs to another owner or was reported stolen.
3. **3-Second Traffic-Light Verification & Single-Use QR Transfers**
   - `sahfee.tech/p/[id]` — Clean hero photo + 🟢/🔴 verdict + real Open Graph link preview.
   - `sahfee.tech/verify` — Paste (`⌘V`), drop, or link-check any marketplace screenshot.
   - `sahfee.tech/claim/[token]` — Real scannable QR code & one-time link to hand over verified ownership at pickup.

---

## 30-Second Local Quickstart (Zero Config)

Works out of the box with **no external database, cloud account, or API keys**:

```bash
git clone https://github.com/webthurwa/sahfee.git sahfee
cd sahfee
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first boot, Sahfee automatically generates a local Ed25519 keypair and persists proofs & binary images in `.sahfee-data/`.

---

## Integrate Into Any Marketplace (2 Lines of HTML)

### 1. Drop-in Verification Badge (`@sahfee/widget` — MIT)

```html
<script src="https://sahfee.tech/embed.js" defer></script>
<sahfee-badge proof-id="shf_abc12345"></sahfee-badge>
```

Point `api-base="https://your-sahfee.example.com"` at your own self-hosted server, or set `theme="light"`.

### 2. Offline Cryptographic Verification (`@sahfee/sdk` — MIT)

Verify any Sahfee proof offline using standard WebCrypto `Ed25519` and public keys from `/.well-known/sahfee-keys.json`:

```js
import { SahfeeClient, verifyProofOffline, extractProofFromJpeg } from "@sahfee/sdk";

const client = new SahfeeClient({ baseUrl: "https://sahfee.tech" });
const { keys } = await client.fetchPublicKeys();
const proof = await client.getProof("shf_abc12345");

const isValid = await verifyProofOffline(proof.signedProof, keys[0]);
console.log("Ed25519 signature valid:", isValid);
```

### 3. REST API v1

See the complete OpenAPI 3.1 spec in [`docs/openapi.yaml`](./docs/openapi.yaml) or hit `GET /api/v1` for machine-readable discovery:

| Endpoint | Purpose |
| :--- | :--- |
| `POST /api/v1/proofs` | Create & Ed25519-sign a verified photo proof |
| `GET /api/v1/proofs/[id]` | Fetch public proof metadata |
| `GET /api/v1/proofs/[id]/image` | Serve clean self-verifying JPEG image |
| `PATCH /api/v1/proofs/[id]` | Report an item stolen (`ownerSecret` required) |
| `POST /api/v1/proofs/[id]/transfer` | Generate a single-use QR / transfer link |
| `POST /api/v1/claims/[token]` | Redeem ownership transfer |
| `POST /api/v1/verify` | Verify photo (embedded Ed25519 + pHash fallback) or proof link |
| `GET /.well-known/sahfee-keys.json` | Public Ed25519 JWKS for offline verification |

---

## Self-Hosting With Docker

```bash
cp .env.example .env
# Generate a production Ed25519 private key:
# openssl genpkey -algorithm ED25519 | base64 | tr -d '\n'
docker compose up -d --build
```

Proof metadata, pHash indexes, and binary images persist in the mounted `sahfee_data` volume (`/app/.sahfee-data`).

### Pluggable Storage Adapters

Sahfee separates storage behind `ProofStorageAdapter` ([`src/lib/storage/types.ts`](./src/lib/storage/types.ts)):
- **`local`** *(default)* — Zero-config atomic JSON + disk images + in-memory 4×16-bit Pigeonhole pHash index.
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

## Licensing

Sahfee uses a dual-layer open-source license designed for effortless marketplace adoption and sustainable open-source development:

- **Embeddable SDK, Widget & Spec (`packages/sdk/`, `packages/widget/`, `public/embed.js`, `docs/`)**: **MIT License** — use freely inside any open-source or proprietary marketplace.
- **Sahfee Server Application**: **GNU AGPLv3 (`AGPL-3.0-only`)** — free to inspect, modify, and self-host; modifications served over a network must remain open source.
- **Enterprise / On-Premise**: Contact the maintainers for commercial licensing, private VPC deployments, and SLA support.

See [`LICENSE`](./LICENSE) for details.
