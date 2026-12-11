/**
 * Sahfee Ed25519 Cryptographic Proof Signer & Verifier
 *
 * Uses built-in Node.js WebCrypto / node:crypto (zero external dependencies).
 * - Production: loads private key from `SAHFEE_SIGNING_PRIVATE_KEY` (PEM or base64 PEM).
 * - Local dev / self-hosting: auto-generates and persists a keypair in `.sahfee-data/signing-key.json`
 *   so `npm install && npm run dev` works immediately with zero configuration.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ProofManifest, SignedProof } from "./types";

export interface PublicJwk extends crypto.JsonWebKey {
  kty: "OKP";
  crv: "Ed25519";
  alg: "EdDSA";
  use: "sig";
  kid: string;
  x: string;
}

interface PersistedKeyFile {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
  createdAt: string;
}

interface LoadedSigningKey {
  keyId: string;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicJwk: PublicJwk;
}

declare global {
  var __sahfeeSigningKey: LoadedSigningKey | undefined;
}

function getDataDir(): string {
  return process.env.SAHFEE_DATA_DIR || path.join(process.cwd(), ".sahfee-data");
}

function deriveKeyId(publicKey: crypto.KeyObject): string {
  const der = publicKey.export({ type: "spki", format: "der" });
  const digest = crypto.createHash("sha256").update(der).digest("hex").slice(0, 12);
  return `shf-ed25519-${digest}`;
}

function buildPublicJwk(publicKey: crypto.KeyObject, keyId: string): PublicJwk {
  const exported = publicKey.export({ format: "jwk" }) as { x?: string };
  if (!exported.x) {
    throw new Error("Failed to export Ed25519 public key as JWK");
  }
  return {
    kty: "OKP",
    crv: "Ed25519",
    alg: "EdDSA",
    use: "sig",
    kid: keyId,
    x: exported.x,
  };
}

function decodeEnvPem(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes("BEGIN PRIVATE KEY")) {
    return trimmed.replace(/\\n/g, "\n");
  }
  return Buffer.from(trimmed, "base64").toString("utf-8");
}

function loadOrCreateSigningKey(): LoadedSigningKey {
  if (global.__sahfeeSigningKey) {
    return global.__sahfeeSigningKey;
  }

  // 1. Production / env-configured Ed25519 key
  const envPrivateKey = process.env.SAHFEE_SIGNING_PRIVATE_KEY;
  if (envPrivateKey) {
    const pem = decodeEnvPem(envPrivateKey);
    const privateKey = crypto.createPrivateKey(pem);
    const publicKey = crypto.createPublicKey(privateKey);
    const keyId = process.env.SAHFEE_SIGNING_KEY_ID || deriveKeyId(publicKey);
    const loaded: LoadedSigningKey = {
      keyId,
      privateKey,
      publicKey,
      publicJwk: buildPublicJwk(publicKey, keyId),
    };
    global.__sahfeeSigningKey = loaded;
    return loaded;
  }

  // 2. Local persisted keypair for zero-config open-source development
  const dataDir = getDataDir();
  const keyFilePath = path.join(dataDir, "signing-key.json");

  try {
    if (fs.existsSync(keyFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(keyFilePath, "utf-8")) as PersistedKeyFile;
      const privateKey = crypto.createPrivateKey(parsed.privateKeyPem);
      const publicKey = crypto.createPublicKey(parsed.publicKeyPem);
      const loaded: LoadedSigningKey = {
        keyId: parsed.keyId || deriveKeyId(publicKey),
        privateKey,
        publicKey,
        publicJwk: buildPublicJwk(publicKey, parsed.keyId || deriveKeyId(publicKey)),
      };
      global.__sahfeeSigningKey = loaded;
      return loaded;
    }
  } catch (err) {
    console.warn("Could not read persisted signing key, regenerating:", err);
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const keyId = deriveKeyId(publicKey);

  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const filePayload: PersistedKeyFile = {
      keyId,
      privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
      createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(keyFilePath, JSON.stringify(filePayload, null, 2), { mode: 0o600 });
  } catch (err) {
    // Serverless read-only filesystems fall back to ephemeral in-memory key unless env var is set
    console.warn("Could not persist local Ed25519 key to disk (set SAHFEE_SIGNING_PRIVATE_KEY in production):", err);
  }

  const loaded: LoadedSigningKey = {
    keyId,
    privateKey,
    publicKey,
    publicJwk: buildPublicJwk(publicKey, keyId),
  };
  global.__sahfeeSigningKey = loaded;
  return loaded;
}

/**
 * Deterministic canonical JSON encoding of a ProofManifest.
 * Keys are serialized in fixed alphabetical order so third-party verifiers
 * in any language produce the exact same signed byte sequence.
 */
export function canonicalizeManifest(manifest: ProofManifest): Buffer {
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
  return Buffer.from(JSON.stringify(ordered), "utf-8");
}

export function getIssuerOrigin(): string {
  return (process.env.NEXT_PUBLIC_SAHFEE_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
}

export function getActiveKeyId(): string {
  return loadOrCreateSigningKey().keyId;
}

export function getPublicKeySet(): { issuer: string; keys: PublicJwk[] } {
  const key = loadOrCreateSigningKey();
  return {
    issuer: getIssuerOrigin(),
    keys: [key.publicJwk],
  };
}

export function computeImageSha256(imageBytes: Buffer | Uint8Array): string {
  return crypto.createHash("sha256").update(imageBytes).digest("hex");
}

export function signProofManifest(
  input: Omit<ProofManifest, "version" | "issuer" | "keyId">
): SignedProof {
  const key = loadOrCreateSigningKey();
  const manifest: ProofManifest = {
    version: "1",
    issuer: getIssuerOrigin(),
    keyId: key.keyId,
    ...input,
  };

  const payload = canonicalizeManifest(manifest);
  const sigBuffer = crypto.sign(null, payload, key.privateKey);

  return {
    manifest,
    algorithm: "Ed25519",
    signature: sigBuffer.toString("base64url"),
  };
}

export function verifySignedProof(
  signedProof: SignedProof,
  publicJwkOverride?: PublicJwk
): boolean {
  try {
    if (!signedProof || signedProof.algorithm !== "Ed25519" || !signedProof.manifest || !signedProof.signature) {
      return false;
    }

    const publicKey = publicJwkOverride
      ? crypto.createPublicKey({ key: publicJwkOverride, format: "jwk" })
      : loadOrCreateSigningKey().publicKey;

    const payload = canonicalizeManifest(signedProof.manifest);
    const sigBuffer = Buffer.from(signedProof.signature, "base64url");
    return crypto.verify(null, payload, publicKey, sigBuffer);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(bytes: number = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashSecret(rawSecret: string): string {
  return crypto.createHash("sha256").update(rawSecret).digest("hex");
}

export function verifySecretHash(rawSecret: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashSecret(rawSecret), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Generates a cryptographically secure 6-digit delivery confirmation PIN (100000-999999)
 * using Node's CSPRNG (crypto.randomInt).
 */
export function generateDeliveryPin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Hashes a 6-digit delivery PIN salted with the unique high-entropy transfer token.
 * Plaintext PINs are never persisted to disk or databases.
 */
export function hashDeliveryPin(token: string, rawPin: string): string {
  return crypto
    .createHash("sha256")
    .update(`sahfee-pin:v1:${token}:${rawPin.trim()}`)
    .digest("hex");
}

/**
 * Constant-time verification of a 6-digit delivery PIN against its salted hash.
 */
export function verifyDeliveryPinHash(
  token: string,
  rawPin: string,
  expectedHash: string
): boolean {
  const actual = Buffer.from(hashDeliveryPin(token, rawPin), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}
