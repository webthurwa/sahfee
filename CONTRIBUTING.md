# Contributing to Sahfee

Thank you for helping make peer-to-peer marketplaces safer and scam-free. Sahfee is designed to be simple for both human contributors and AI coding agents to run, understand, and extend.

## Quick Setup

```bash
npm install
npm run dev
```

No external database, cloud account, or environment variables are required for local development.

## Repository Map

```text
src/
  app/
    page.tsx                          # Mobile-first live camera capture studio
    p/[id]/page.tsx                   # 3-second buyer proof display & OG card
    verify/page.tsx                   # Paste, drop, or link photo verifier
    claim/[token]/page.tsx            # Single-use ownership transfer claim page
    .well-known/sahfee-keys.json/     # Public Ed25519 JWKS endpoint
    api/v1/                           # REST API v1 routes
  lib/
    proof/                            # Ed25519 signer, JPEG metadata, proof service
    phash/                            # 64-bit DCT perceptual hash engine
    storage/                          # Pluggable ProofStorageAdapter (local disk default)
    session/                          # Lightweight local seller secret store
packages/
  sdk/                                # MIT zero-dependency JS/TS client & offline verifier
  widget/                             # MIT <sahfee-badge> Shadow DOM Web Component
docs/
  openapi.yaml                        # MIT OpenAPI 3.1 API specification
```

## High-Impact Contribution Ideas

- **Storage Adapters:** Implement `ProofStorageAdapter` for PostgreSQL, SQLite (`better-sqlite3`), Supabase, or S3/Cloudflare R2 image buckets.
- **Marketplace Plugins:** Build MIT-licensed plugins wrapping `@sahfee/widget` and `@sahfee/sdk` for Shopify, WooCommerce, WordPress, Discourse, or React Native.
- **Content Credentials (C2PA):** Extend `src/lib/proof/jpegMetadata.ts` with full C2PA JUMBF box export alongside our lightweight `SAHFEE:v1:` COM segment.
- **Browser Extension:** Right-click any Facebook Marketplace or Craigslist listing photo to run `POST /api/v1/verify` inline.

## Pull Request Checklist

Before opening a PR, make sure every check passes cleanly:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Guidelines

- Keep client surfaces free of crypto/Web3 jargon.
- Keep touch targets at least `44x44px` and test layouts at mobile viewport widths (`375px–430px`).
- Never commit secrets, `.env` files, or hardcoded cloud API keys.
- All contributions to `packages/` and `docs/` are accepted under the **MIT License**; contributions to the core server app are accepted under **AGPL-3.0-only**.
