# Security Policy

## Cryptographic Model

Sahfee relies on open, auditable public-key cryptography rather than security by obscurity:

- **Ed25519 Proof Signing:** Canonical JSON manifests are signed server-side using `Ed25519`. Public keys are published at `GET /.well-known/sahfee-keys.json` so third parties can verify signatures offline without trusting runtime API responses.
- **Owner Authorization:** Sensitive mutations (creating transfer links, flagging an item stolen, or deleting a proof) require the proof's high-entropy `ownerSecret`, stored only as a SHA-256 digest (`ownerSecretHash`) on the server and compared with `crypto.timingSafeEqual`.
- **Zero Hardcoded Secrets:** All production keys and optional cloud storage credentials are injected strictly via environment variables (see `.env.example`).

## Production Self-Hosting Checklist

1. Generate and set a dedicated `SAHFEE_SIGNING_PRIVATE_KEY` in your secret manager—never rely on an ephemeral local key in production.
2. Serve Sahfee strictly over HTTPS (required for mobile camera streaming and protecting bearer `ownerSecret` tokens in transit).
3. Place a reverse proxy or edge WAF (Cloudflare, Nginx, Cloud Armor) in front of `POST /api/v1/proofs` and `POST /api/v1/verify` with sensible IP rate limits.
4. Back up your persistent `SAHFEE_DATA_DIR` volume or configure an external database/object storage adapter.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, use GitHub's private Security Advisory reporting feature on the repository (or contact the maintainers directly) with:
- A clear description of the vulnerability and reproduction steps
- Affected endpoints or files
- Suggested mitigation if known

We aim to acknowledge reports within 48 hours and publish coordinated fixes promptly.
