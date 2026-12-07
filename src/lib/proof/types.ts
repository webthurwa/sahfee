/**
 * Sahfee Core Proof Types
 *
 * Zero-crypto, open-standard types for verifiable physical-possession photos.
 * Designed for direct use by Sahfee Server and third-party marketplace SDKs.
 */

export type ProofStatus = "verified" | "in_transit" | "transferred" | "reported_stolen";

export type TransferMode = "in_person" | "delivery";

export interface LivenessSummary {
  score: number;
  method: string;
  screenCheckPassed: boolean;
  verifiedAt: string;
}

/**
 * Canonical payload signed with Ed25519 by the Sahfee issuer key.
 * This compact object can be embedded invisibly inside JPEG metadata
 * and verified offline against `/.well-known/sahfee-keys.json`.
 */
export interface ProofManifest {
  version: "1";
  proofId: string;
  capturedAt: string;
  sha256: string;
  pHash: string;
  itemTitle: string;
  livenessScore: number;
  issuer: string;
  keyId: string;
}

export interface SignedProof {
  manifest: ProofManifest;
  algorithm: "Ed25519";
  /** Base64url-encoded 64-byte Ed25519 signature over canonical JSON manifest */
  signature: string;
}

export interface TransferHistoryEntry {
  fromLabel: string;
  toLabel: string;
  transferredAt: string;
  mode?: TransferMode;
  carrierName?: string;
  trackingRef?: string;
}

export interface ProofRecord {
  proofId: string;
  itemTitle: string;
  imageUrl: string;
  mimeType: string;
  sha256: string;
  pHashHex: string;
  pHashBinary: string;
  capturedAt: string;
  status: ProofStatus;
  liveness: LivenessSummary;
  ownerId: string;
  ownerLabel: string;
  /** SHA-256 hex digest of the seller's control secret (never returned publicly) */
  ownerSecretHash: string;
  transferCount: number;
  transferHistory: TransferHistoryEntry[];
  signedProof: SignedProof;
}

/**
 * Public-safe projection of a ProofRecord (never includes ownerSecretHash).
 */
export type PublicProofRecord = Omit<ProofRecord, "ownerSecretHash">;

export interface TransferClaim {
  token: string;
  proofId: string;
  itemTitle: string;
  imageUrl: string;
  sellerLabel: string;
  mode: TransferMode;
  pinRequired: boolean;
  /** Salted SHA-256 digest of the 6-digit buyer delivery PIN (never exposed publicly) */
  deliveryPinHash?: string;
  failedAttempts?: number;
  maxAttempts?: number;
  carrierName?: string;
  trackingRef?: string;
  buyerHint?: string;
  expiresAt: string;
  createdAt: string;
}

export type PublicTransferClaim = Omit<TransferClaim, "deliveryPinHash">;

export function toPublicClaim(claim: TransferClaim): PublicTransferClaim {
  const { deliveryPinHash: _pinHash, ...pub } = claim;
  void _pinHash;
  return pub;
}

export type VerifyVerdict =
  | "authentic"
  | "in_transit"
  | "stolen_or_reused"
  | "reported_stolen"
  | "unverified";

export interface VerifyMatchDetails {
  proof: PublicProofRecord;
  matchSource: "embedded_signature" | "phash_match" | "id_lookup";
  signatureValid: boolean;
  similarityPercent: number;
  hammingDistance: number;
  sellerMismatch: boolean;
}

export interface VerifyResult {
  verdict: VerifyVerdict;
  headline: string;
  summary: string;
  queryPHash?: string;
  match?: VerifyMatchDetails;
  suggestions?: string[];
}

export function toPublicProof(record: ProofRecord): PublicProofRecord {
  const { ownerSecretHash: _secret, ...publicRecord } = record;
  void _secret;
  return publicRecord;
}
