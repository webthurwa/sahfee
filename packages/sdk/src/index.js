/**
 * @sahfee/sdk (MIT License)
 *
 * Zero-dependency client & offline cryptographic verifier for Sahfee photo proofs.
 * Works in modern browsers, Cloudflare Workers, Deno, Bun, and Node.js >= 20.
 */

const MAGIC_PREFIX = "SAHFEE:v1:";

/**
 * Deterministic canonical JSON encoding matching Sahfee Server's Ed25519 signer.
 */
export function canonicalizeManifest(manifest) {
  const ordered = {
    capturedAt: manifest.capturedAt,
    issuer: manifest.issuer,
    itemTitle: manifest.itemTitle,
    keyId: manifest.keyId,
    livenessScore: manifest.livenessScore,
    pHash: manifest.pHash,
    proofId: manifest.proofId,
    sha256: manifest.sha256,
    version: manifest.version,
  };
  return new TextEncoder().encode(JSON.stringify(ordered));
}

function base64UrlToBytes(b64url) {
  const normalized = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(padded, "base64"));
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Extracts an invisibly embedded SAHFEE:v1 SignedProof from a clean JPEG Uint8Array.
 * Returns null if the JPEG has no Sahfee metadata or was stripped by a platform.
 */
export function extractProofFromJpeg(jpegBytes) {
  if (!jpegBytes || jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset + 4 <= jpegBytes.length) {
    if (jpegBytes[offset] !== 0xff) break;
    while (offset < jpegBytes.length && jpegBytes[offset] === 0xff) offset++;
    if (offset >= jpegBytes.length) break;

    const marker = jpegBytes[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

    if (offset + 2 > jpegBytes.length) break;
    const length = (jpegBytes[offset] << 8) | jpegBytes[offset + 1];
    if (length < 2 || offset + length > jpegBytes.length) break;

    if (marker === 0xfe) {
      const text = new TextDecoder().decode(jpegBytes.subarray(offset + 2, offset + length));
      if (text.startsWith(MAGIC_PREFIX)) {
        try {
          const parsed = JSON.parse(text.slice(MAGIC_PREFIX.length));
          if (parsed?.manifest?.proofId && parsed?.signature && parsed?.algorithm === "Ed25519") {
            return parsed;
          }
        } catch {
          return null;
        }
      }
    }
    offset += length;
  }
  return null;
}

/**
 * Verifies a Sahfee SignedProof completely offline using standard WebCrypto Ed25519
 * against a public JWK fetched from `/.well-known/sahfee-keys.json`.
 */
export async function verifyProofOffline(signedProof, publicKeyJwk) {
  if (!signedProof || signedProof.algorithm !== "Ed25519" || !signedProof.manifest || !signedProof.signature) {
    return false;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("WebCrypto SubtleCrypto is unavailable in this runtime.");
  }

  try {
    const key = await subtle.importKey(
      "jwk",
      publicKeyJwk,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const payload = canonicalizeManifest(signedProof.manifest);
    const signature = base64UrlToBytes(signedProof.signature);
    return await subtle.verify({ name: "Ed25519" }, key, signature, payload);
  } catch {
    return false;
  }
}

/**
 * Lightweight API client for marketplaces integrating a hosted or self-hosted Sahfee server.
 */
export class SahfeeClient {
  constructor(options = {}) {
    const fallbackOrigin =
      typeof globalThis !== "undefined" &&
      globalThis.location &&
      typeof globalThis.location.origin === "string" &&
      globalThis.location.origin.startsWith("http")
        ? globalThis.location.origin
        : "http://localhost:3000";
    this.baseUrl = (options.baseUrl || fallbackOrigin).replace(/\/$/, "");
    this.fetchImpl = options.fetch || globalThis.fetch.bind(globalThis);
  }

  async fetchPublicKeys() {
    const res = await this.fetchImpl(`${this.baseUrl}/.well-known/sahfee-keys.json`);
    if (!res.ok) throw new Error(`Failed to fetch public keys (${res.status})`);
    return res.json();
  }

  async getProof(proofId) {
    const res = await this.fetchImpl(`${this.baseUrl}/api/v1/proofs/${encodeURIComponent(proofId)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Failed to fetch proof (${res.status})`);
    const data = await res.json();
    return data.proof;
  }

  async verify(input) {
    const res = await this.fetchImpl(`${this.baseUrl}/api/v1/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`Verification failed (${res.status})`);
    return res.json();
  }

  async createProof(input) {
    const res = await this.fetchImpl(`${this.baseUrl}/api/v1/proofs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Failed to create proof (${res.status})`);
    return data;
  }
}
