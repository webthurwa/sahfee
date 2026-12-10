/**
 * Sahfee Core Proof Types
 *
 * Zero-crypto, open-standard types for verifiable physical-possession photos,
 * live-anchored gallery batches, privacy-first hash-only proofs, zero-knowledge
 * passkey vaults, automated live-challenge disputes, and authorized agent links.
 */

export type ProofStatus =
  | "verified"
  | "in_transit"
  | "transferred"
  | "reported_stolen"
  | "disputed"
  | "revoked_by_challenge";

export type ProofTier = "live" | "live_anchored";

export type PrivacyMode = "standard" | "hash_only";

export type TransferMode = "in_person" | "delivery";

export interface LivenessSummary {
  score: number;
  method: string;
  screenCheckPassed: boolean;
  verifiedAt: string;
}

/**
 * Compact client-extracted visual descriptor used to verify that gallery photos
 * depict the same physical object as a live anchor photo (or live challenge).
 */
export interface VisualDescriptor {
  /** 24-bin normalized HSV hue/saturation/value histogram */
  colorHistogram: number[];
  /** 16-cell (4x4) average luma grid normalized 0..1 */
  spatialGrid: number[];
  /** 8-bin gradient orientation histogram normalized 0..1 */
  edgeHistogram: number[];
  width?: number;
  height?: number;
}

/**
 * Canonical payload signed with Ed25519 by the Sahfee issuer key.
 * Keep these 9 fields fixed for SAHFEE:v1 offline SDK backwards compatibility.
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

export type AuthorizedAgentStatus = "active" | "revoked" | "expired" | "closed_by_sale";

export interface AuthorizedAgent {
  agentId: string;
  agentLabel: string;
  canAttachOwnPhotos: boolean;
  status: AuthorizedAgentStatus;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
  attachedProofIds: string[];
}

export interface AgentInvite {
  token: string;
  proofId: string;
  agentId: string;
  agentLabel: string;
  ownerLabel: string;
  itemTitle: string;
  canAttachOwnPhotos: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface DisputeRecord {
  challengeId: string;
  challengerProofId: string;
  openedAt: string;
  counterDeadlineAt: string;
  similarityScore: number;
  originalityWin: boolean;
  resolution: "pending_counter" | "revoked_by_challenge" | "cleared_by_owner";
  resolvedAt?: string;
}

export interface LiveChallenge {
  challengeId: string;
  targetProofId: string;
  nonceCode: string;
  promptText: string;
  createdAt: string;
  expiresAt: string;
  purpose: "dispute" | "counter_dispute";
  consumed?: boolean;
}

export type CaptureSessionStatus = "pending" | "completed" | "expired";

export interface CaptureSessionPendingPhoto {
  pHashHex: string;
  sha256?: string;
  visualDescriptor?: VisualDescriptor;
  label?: string;
}

export interface CaptureSession {
  sessionId: string;
  itemTitle: string;
  ownerLabel: string;
  marketplaceName?: string;
  pendingPhotos: CaptureSessionPendingPhoto[];
  status: CaptureSessionStatus;
  createdAt: string;
  expiresAt: string;
  completedAt?: string;
  masterProofId?: string;
  attachedProofIds?: string[];
  proofUrl?: string;
  masterProof?: PublicProofRecord;
  attachedProofs?: PublicProofRecord[];
  matchSummary?: {
    matchedCount: number;
    rejectedCount: number;
    averageSimilarity: number;
  };
}

export interface EncryptedVaultRecord {
  vaultId: string;
  /** SHA-256 hex digest of the client-derived vaultAuthToken (never returned publicly) */
  vaultAuthHash: string;
  /** Base64url AES-256-GCM ciphertext of the user's passport secret keyring */
  ciphertext: string;
  /** Base64url 12-byte AES-GCM IV */
  iv: string;
  /** Optional Passkey credential metadata (credentialId + PRF salt + wrapped Master Key) */
  passkeyCredentialId?: string;
  passkeyPrfSalt?: string;
  wrappedMasterKey?: string;
  wrappedMasterKeyIv?: string;
  version: number;
  updatedAt: string;
}

export type PublicVaultRecord = Omit<EncryptedVaultRecord, "vaultAuthHash">;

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
  /** Optional client-generated HKDF salt for deterministic Passkey/Recovery derivation */
  secretSalt?: string;
  /** Optional hash of prior owners' anonymization tokens */
  priorOwnerHashes?: string[];
  transferCount: number;
  transferHistory: TransferHistoryEntry[];
  signedProof: SignedProof;

  // Pillar 1: Gallery Multi-Select + 1 Live Anchor Shot
  proofTier?: ProofTier;
  anchorProofId?: string;
  bundleId?: string;
  attachedProofIds?: string[];
  anchorSimilarityScore?: number;
  anchorMatchTag?: "strong_match" | "detail_angle";
  visualDescriptor?: VisualDescriptor;
  imageWidth?: number;
  imageHeight?: number;

  // Pillar 2: Opt-In Hash-Only Privacy Mode
  privacyMode?: PrivacyMode;
  imageStored?: boolean;

  // Pillar 4: Automated Live Challenge Dispute
  dispute?: DisputeRecord;

  // Pillar 5: Authorized Agent Delegation
  authorizedAgents?: AuthorizedAgent[];
  parentProofId?: string;
  authorizedAgentId?: string;
  authorizedAgentLabel?: string;
}

/**
 * Public-safe projection of a ProofRecord (never includes ownerSecretHash or priorOwnerHashes).
 */
export type PublicProofRecord = Omit<ProofRecord, "ownerSecretHash" | "priorOwnerHashes">;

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

export function toPublicVault(vault: EncryptedVaultRecord): PublicVaultRecord {
  const { vaultAuthHash: _authHash, ...pub } = vault;
  void _authHash;
  return pub;
}

export type VerifyVerdict =
  | "authentic"
  | "in_transit"
  | "stolen_or_reused"
  | "reported_stolen"
  | "disputed"
  | "unverified";

export interface AuthorizedAgentMatch {
  agentId: string;
  agentLabel: string;
  ownerLabel: string;
  masterProofId: string;
  expiresAt: string;
}

export interface VerifyMatchDetails {
  proof: PublicProofRecord;
  matchSource: "embedded_signature" | "phash_match" | "id_lookup";
  signatureValid: boolean;
  similarityPercent: number;
  hammingDistance: number;
  sellerMismatch: boolean;
  authorizedAgentMatch?: AuthorizedAgentMatch;
  masterProof?: PublicProofRecord;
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
  const { ownerSecretHash: _secret, priorOwnerHashes: _prior, ...publicRecord } = record;
  void _secret;
  void _prior;
  return publicRecord;
}
