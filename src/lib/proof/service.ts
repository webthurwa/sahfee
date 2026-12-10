/**
 * Sahfee Core Proof Service
 *
 * Orchestrates:
 *  - Live photo proof creation & Ed25519 signing (plus opt-in Hash-Only privacy mode)
 *  - Pillar 1: Gallery Multi-Select + 1 Live Anchor Shot batch verification
 *  - Pillar 2: Cascading "Delete All My Data" erasure
 *  - Pillar 3: Zero-Knowledge HKDF / Passkey Encrypted Vault persistence
 *  - Pillar 4: Automated Live Challenge Dispute & 24h Counter-Challenge override
 *  - Pillar 5: Master Proof Authorized Agent Delegation + Automatic Sale Kill-Switch
 */

import { computePHashFromDataUrl, hexToBinaryPHash } from "../phash/perceptualHash";
import { getProofStorage } from "../storage";
import {
  evaluateOriginalityAdvantage,
  evaluateVisualAnchorMatch,
  isValidVisualDescriptor,
  parseImageDimensions,
} from "../vision/anchorMatcher";
import {
  bytesToDataUrl,
  embedSignedProofInJpeg,
  extractSignedProofFromJpeg,
  parseImageDataUrl,
} from "./jpegMetadata";
import {
  computeImageSha256,
  generateDeliveryPin,
  generateOpaqueToken,
  getIssuerOrigin,
  hashDeliveryPin,
  hashSecret,
  signProofManifest,
  verifyDeliveryPinHash,
  verifySecretHash,
  verifySignedProof,
} from "./signer";
import {
  AgentInvite,
  AuthorizedAgent,
  AuthorizedAgentMatch,
  CaptureSession,
  CaptureSessionPendingPhoto,
  EncryptedVaultRecord,
  LiveChallenge,
  LivenessSummary,
  PrivacyMode,
  ProofRecord,
  ProofTier,
  PublicProofRecord,
  PublicTransferClaim,
  PublicVaultRecord,
  TransferClaim,
  TransferMode,
  VerifyResult,
  VisualDescriptor,
  toPublicClaim,
  toPublicProof,
  toPublicVault,
} from "./types";

const MAX_GALLERY_PHOTOS_PER_ANCHOR = 8;
const COUNTER_CHALLENGE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
const LIVE_CHALLENGE_TTL_MS = 3 * 60 * 1000; // 3 minutes
const DEFAULT_AGENT_TTL_DAYS = 14;
const MAX_AGENT_TTL_DAYS = 60;

const CHALLENGE_PROMPTS = [
  "Hold the item slightly angled to the left in natural lighting.",
  "Capture the item slightly angled to the right showing a recognizable detail.",
  "Step slightly closer and frame the item clearly without filming another screen.",
  "Tilt your phone slightly downward to show the item's surface texture live.",
];

function generateShortProofId(): string {
  const rand = generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8);
  return `shf_${rand}`;
}

function generateShortId(prefix: string): string {
  const rand = generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8);
  return `${prefix}_${rand}`;
}

function generateChallengeNonce(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const raw = generateOpaqueToken(8);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += chars[raw.charCodeAt(i % raw.length) % chars.length];
  }
  return `${out.slice(0, 3)}-${out.slice(3, 6)}`;
}

function normalizeHandle(label: string): string {
  return label.trim().toLowerCase().replace(/^@/, "");
}

function handlesMatch(claimed: string, target: string): boolean {
  const a = normalizeHandle(claimed);
  const b = normalizeHandle(target);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

function isValidSha256Hex(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value.trim());
}

/**
 * Lazily finalizes expired 24h disputes and expired agent authorizations on read.
 */
async function syncProofTemporalState(record: ProofRecord): Promise<ProofRecord> {
  const nowMs = Date.now();
  let mutated = false;
  let updated = record;

  if (
    updated.status === "disputed" &&
    updated.dispute &&
    updated.dispute.resolution === "pending_counter" &&
    new Date(updated.dispute.counterDeadlineAt).getTime() <= nowMs
  ) {
    updated = {
      ...updated,
      status: "revoked_by_challenge",
      dispute: {
        ...updated.dispute,
        resolution: "revoked_by_challenge",
        resolvedAt: new Date(nowMs).toISOString(),
      },
    };
    mutated = true;
  }

  if (updated.authorizedAgents && updated.authorizedAgents.length > 0) {
    let agentsChanged = false;
    const nextAgents = updated.authorizedAgents.map((agent) => {
      if (agent.status === "active" && new Date(agent.expiresAt).getTime() <= nowMs) {
        agentsChanged = true;
        return { ...agent, status: "expired" as const };
      }
      return agent;
    });
    if (agentsChanged) {
      updated = { ...updated, authorizedAgents: nextAgents };
      mutated = true;
    }
  }

  if (mutated) {
    const storage = getProofStorage();
    await storage.saveProof(updated);
  }
  return updated;
}

export interface CreateProofInput {
  itemTitle: string;
  imageDataUrl: string;
  pHashHex?: string;
  ownerLabel?: string;
  liveness?: Partial<LivenessSummary>;
  privacyMode?: PrivacyMode;
  ownerSecretHash?: string;
  secretSalt?: string;
  visualDescriptor?: VisualDescriptor;
  // Internal / linked proof metadata
  proofTier?: ProofTier;
  anchorProofId?: string;
  bundleId?: string;
  anchorSimilarityScore?: number;
  anchorMatchTag?: "strong_match" | "detail_angle";
  parentProofId?: string;
  authorizedAgentId?: string;
  authorizedAgentLabel?: string;
  ownerIdOverride?: string;
}

export interface CreateProofOutput {
  proof: PublicProofRecord;
  /** Returned only when server generated the secret; omitted if client supplied ownerSecretHash */
  ownerSecret?: string;
  proofUrl: string;
  /** Clean photo data URL with the Ed25519 SignedProof invisibly embedded in JPEG metadata */
  selfVerifyingImageDataUrl: string;
}

export async function createVerifiedProof(input: CreateProofInput): Promise<CreateProofOutput> {
  const storage = getProofStorage();

  const { bytes: rawBytes, mimeType } = parseImageDataUrl(input.imageDataUrl);
  if (!mimeType.startsWith("image/")) {
    throw new Error("Unsupported media type. Only image uploads are accepted.");
  }

  if (rawBytes.byteLength > 8 * 1024 * 1024) {
    throw new Error("Image exceeds maximum allowed size of 8 MB.");
  }

  const capturedAt = new Date().toISOString();
  const proofId = generateShortProofId();
  const itemTitle = (input.itemTitle || "Verified Item").trim().slice(0, 120);
  const ownerLabel = (input.ownerLabel || "Verified Seller").trim().slice(0, 80);
  const privacyMode: PrivacyMode = input.privacyMode === "standard" ? "standard" : "hash_only";

  // Compute perceptual hash (prefer client-computed canvas DCT pHash if valid 16-char hex)
  let pHashHex: string;
  let pHashBinary: string;
  if (input.pHashHex && /^[0-9a-fA-F]{16}$/.test(input.pHashHex.trim())) {
    pHashHex = input.pHashHex.trim().toLowerCase();
    pHashBinary = hexToBinaryPHash(pHashHex);
  } else {
    const computed = await computePHashFromDataUrl(input.imageDataUrl);
    pHashHex = computed.hex;
    pHashBinary = computed.binary;
  }

  // Anti-fraud check: reject exact duplicate of an already-registered active proof (Hamming distance <= 2)
  const existingMatches = await storage.findByPHash(pHashBinary, 2);
  const activeExisting = existingMatches.find(
    (m) => m.record.status !== "revoked_by_challenge"
  );
  if (activeExisting) {
    const existing = activeExisting.record;
    throw new Error(
      `This photo matches an already registered Sahfee proof (${existing.proofId}). Duplicate proof creation rejected.`
    );
  }

  const sha256 = computeImageSha256(rawBytes);
  const dims = parseImageDimensions(rawBytes);
  const liveness: LivenessSummary = {
    score: Math.min(100, Math.max(0, Number(input.liveness?.score ?? 98.5))),
    method: input.liveness?.method || "Live Camera Capture",
    screenCheckPassed: input.liveness?.screenCheckPassed ?? true,
    verifiedAt: input.liveness?.verifiedAt || capturedAt,
  };

  // Sign canonical manifest with Ed25519 (strictly 9 SAHFEE:v1 fields)
  const signedProof = signProofManifest({
    proofId,
    capturedAt,
    sha256,
    pHash: pHashHex,
    itemTitle,
    livenessScore: Math.round(liveness.score),
  });

  // Embed signed proof invisibly inside JPEG COM segment (clean photo, zero visible clutter)
  const embeddedBytes =
    mimeType === "image/jpeg" || mimeType === "image/jpg"
      ? embedSignedProofInJpeg(rawBytes, signedProof)
      : rawBytes;

  // Pillar 2B: Hash-Only privacy mode never persists raw image bytes on Sahfee servers
  let imageUrl = "";
  let imageStored = false;
  if (privacyMode === "standard") {
    imageUrl = await storage.saveImage(proofId, Buffer.from(embeddedBytes), mimeType);
    imageStored = true;
  }

  // Pillar 3: Support zero-knowledge client-derived HKDF ownerSecretHash
  let ownerSecret: string | undefined;
  let ownerSecretHash: string;
  if (isValidSha256Hex(input.ownerSecretHash)) {
    ownerSecretHash = input.ownerSecretHash.trim().toLowerCase();
  } else {
    ownerSecret = generateOpaqueToken(24);
    ownerSecretHash = hashSecret(ownerSecret);
  }

  const ownerId =
    input.ownerIdOverride ||
    `usr_${generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8)}`;

  const record: ProofRecord = {
    proofId,
    itemTitle,
    imageUrl,
    mimeType,
    sha256,
    pHashHex,
    pHashBinary,
    capturedAt,
    status: "verified",
    liveness,
    ownerId,
    ownerLabel,
    ownerSecretHash,
    secretSalt: input.secretSalt?.trim().slice(0, 64) || undefined,
    transferCount: 0,
    transferHistory: [],
    signedProof,
    proofTier: input.proofTier || "live",
    privacyMode,
    imageStored,
    anchorProofId: input.anchorProofId,
    bundleId: input.bundleId,
    anchorSimilarityScore: input.anchorSimilarityScore,
    anchorMatchTag: input.anchorMatchTag,
    visualDescriptor: isValidVisualDescriptor(input.visualDescriptor)
      ? input.visualDescriptor
      : undefined,
    imageWidth: dims?.width ?? input.visualDescriptor?.width,
    imageHeight: dims?.height ?? input.visualDescriptor?.height,
    parentProofId: input.parentProofId,
    authorizedAgentId: input.authorizedAgentId,
    authorizedAgentLabel: input.authorizedAgentLabel,
  };

  await storage.saveProof(record);

  const origin = getIssuerOrigin();
  return {
    proof: toPublicProof(record),
    ...(ownerSecret ? { ownerSecret } : {}),
    proofUrl: `${origin}/p/${proofId}`,
    selfVerifyingImageDataUrl: bytesToDataUrl(embeddedBytes, mimeType),
  };
}

/**
 * Pillar 1: Gallery Multi-Select + 1 Live Anchor Shot
 *
 * Accepts 1 mandatory Live Anchor Shot (strict passive liveness) plus 1..8 existing gallery
 * photos, verifies visual consistency against the Live Anchor, signs all photos with Ed25519
 * + invisible JPEG metadata, and links the entire set under a single Master Proof.
 */
export interface CreateBatchProofInput {
  itemTitle: string;
  ownerLabel?: string;
  privacyMode?: PrivacyMode;
  ownerSecretHash?: string;
  secretSalt?: string;
  anchor: {
    imageDataUrl: string;
    pHashHex?: string;
    liveness?: Partial<LivenessSummary>;
    visualDescriptor?: VisualDescriptor;
  };
  galleryPhotos: Array<{
    imageDataUrl: string;
    pHashHex?: string;
    visualDescriptor?: VisualDescriptor;
  }>;
}

export interface CreateBatchProofOutput {
  bundleId: string;
  masterProof: PublicProofRecord;
  attachedProofs: PublicProofRecord[];
  ownerSecret?: string;
  proofUrl: string;
  selfVerifyingImages: Array<{
    proofId: string;
    role: "live_anchor" | "gallery_attached";
    similarityScore: number;
    matchTag?: "strong_match" | "detail_angle";
    dataUrl: string;
  }>;
}

export async function createLiveAnchoredBatch(
  input: CreateBatchProofInput
): Promise<CreateBatchProofOutput> {
  if (!input.anchor?.imageDataUrl) {
    throw new Error("A Live Anchor Shot is required to verify gallery photos.");
  }

  if (!Array.isArray(input.galleryPhotos) || input.galleryPhotos.length === 0) {
    throw new Error("Select at least 1 gallery photo to verify with your Live Anchor Shot.");
  }

  if (input.galleryPhotos.length > MAX_GALLERY_PHOTOS_PER_ANCHOR) {
    throw new Error(
      `You can verify up to ${MAX_GALLERY_PHOTOS_PER_ANCHOR} gallery photos per Live Anchor Shot.`
    );
  }

  const anchorLivenessScore = Number(input.anchor.liveness?.score ?? 0);
  const screenCheckPassed = input.anchor.liveness?.screenCheckPassed === true;
  if (!screenCheckPassed || anchorLivenessScore < 80) {
    throw new Error(
      "Live Anchor Shot did not pass passive liveness checks (screen glare or frozen frame suspected). Please retake your live anchor shot."
    );
  }

  // Pre-compute anchor pHash and evaluate visual similarity for every gallery photo BEFORE persisting
  const anchorPHashHex =
    input.anchor.pHashHex && /^[0-9a-fA-F]{16}$/.test(input.anchor.pHashHex.trim())
      ? input.anchor.pHashHex.trim().toLowerCase()
      : (await computePHashFromDataUrl(input.anchor.imageDataUrl)).hex;

  const evaluations: Array<{
    index: number;
    pHashHex: string;
    scorePercent: number;
    verdict: "strong_match" | "detail_angle";
  }> = [];

  for (let i = 0; i < input.galleryPhotos.length; i++) {
    const photo = input.galleryPhotos[i];
    if (!photo?.imageDataUrl) {
      throw new Error(`Gallery photo #${i + 1} is missing image data.`);
    }

    const photoPHashHex =
      photo.pHashHex && /^[0-9a-fA-F]{16}$/.test(photo.pHashHex.trim())
        ? photo.pHashHex.trim().toLowerCase()
        : (await computePHashFromDataUrl(photo.imageDataUrl)).hex;

    const evalResult = evaluateVisualAnchorMatch({
      anchorDescriptor: input.anchor.visualDescriptor,
      candidateDescriptor: photo.visualDescriptor,
      anchorPHash: anchorPHashHex,
      candidatePHash: photoPHashHex,
    });

    if (evalResult.verdict === "mismatch") {
      throw new Error(
        `Gallery photo #${i + 1} does not visually match your Live Anchor Shot (${evalResult.scorePercent}% match). Remove unrelated photos or retake your Live Anchor showing the item clearly.`
      );
    }

    evaluations.push({
      index: i,
      pHashHex: photoPHashHex,
      scorePercent: evalResult.scorePercent,
      verdict: evalResult.verdict,
    });
  }

  const bundleId = generateShortId("bnd");

  // Resolve shared owner secret hash for the whole bundle
  let generatedOwnerSecret: string | undefined;
  let sharedOwnerSecretHash: string;
  if (isValidSha256Hex(input.ownerSecretHash)) {
    sharedOwnerSecretHash = input.ownerSecretHash.trim().toLowerCase();
  } else {
    generatedOwnerSecret = generateOpaqueToken(24);
    sharedOwnerSecretHash = hashSecret(generatedOwnerSecret);
  }

  const masterResult = await createVerifiedProof({
    itemTitle: input.itemTitle,
    imageDataUrl: input.anchor.imageDataUrl,
    pHashHex: anchorPHashHex,
    ownerLabel: input.ownerLabel,
    liveness: {
      score: anchorLivenessScore,
      method: input.anchor.liveness?.method || "Live Anchor Shot",
      screenCheckPassed: true,
      verifiedAt: input.anchor.liveness?.verifiedAt || new Date().toISOString(),
    },
    privacyMode: input.privacyMode,
    ownerSecretHash: sharedOwnerSecretHash,
    secretSalt: input.secretSalt,
    visualDescriptor: input.anchor.visualDescriptor,
    proofTier: "live",
    bundleId,
  });

  const attachedProofs: PublicProofRecord[] = [];
  const selfVerifyingImages: CreateBatchProofOutput["selfVerifyingImages"] = [
    {
      proofId: masterResult.proof.proofId,
      role: "live_anchor",
      similarityScore: 100,
      matchTag: "strong_match",
      dataUrl: masterResult.selfVerifyingImageDataUrl,
    },
  ];

  const storage = getProofStorage();
  try {
    for (let i = 0; i < input.galleryPhotos.length; i++) {
      const photo = input.galleryPhotos[i];
      const evaluation = evaluations[i];
      const childRes = await createVerifiedProof({
        itemTitle: `${input.itemTitle} (Photo ${i + 1})`,
        imageDataUrl: photo.imageDataUrl,
        pHashHex: evaluation.pHashHex,
        ownerLabel: input.ownerLabel,
        liveness: {
          score: anchorLivenessScore,
          method: `Live-Anchored Gallery (${evaluation.scorePercent}% match)`,
          screenCheckPassed: true,
          verifiedAt: masterResult.proof.capturedAt,
        },
        privacyMode: input.privacyMode,
        ownerSecretHash: sharedOwnerSecretHash,
        secretSalt: input.secretSalt,
        visualDescriptor: photo.visualDescriptor,
        proofTier: "live_anchored",
        anchorProofId: masterResult.proof.proofId,
        bundleId,
        anchorSimilarityScore: evaluation.scorePercent,
        anchorMatchTag: evaluation.verdict,
        ownerIdOverride: masterResult.proof.ownerId,
      });

      attachedProofs.push(childRes.proof);
      selfVerifyingImages.push({
        proofId: childRes.proof.proofId,
        role: "gallery_attached",
        similarityScore: evaluation.scorePercent,
        matchTag: evaluation.verdict,
        dataUrl: childRes.selfVerifyingImageDataUrl,
      });
    }
  } catch (err) {
    // Roll back partial batch so we never leave dangling proofs on duplicate error
    await deleteProofCascade(masterResult.proof.proofId);
    throw err;
  }

  // Record attachedProofIds on master proof
  const masterFull = await storage.getProof(masterResult.proof.proofId);
  if (masterFull) {
    masterFull.attachedProofIds = attachedProofs.map((p) => p.proofId);
    await storage.saveProof(masterFull);
    return {
      bundleId,
      masterProof: toPublicProof(masterFull),
      attachedProofs,
      ...(generatedOwnerSecret ? { ownerSecret: generatedOwnerSecret } : {}),
      proofUrl: masterResult.proofUrl,
      selfVerifyingImages,
    };
  }

  return {
    bundleId,
    masterProof: masterResult.proof,
    attachedProofs,
    ...(generatedOwnerSecret ? { ownerSecret: generatedOwnerSecret } : {}),
    proofUrl: masterResult.proofUrl,
    selfVerifyingImages,
  };
}

export async function getPublicProofById(proofId: string): Promise<PublicProofRecord | null> {
  const storage = getProofStorage();
  const raw = await storage.getProof(proofId);
  if (!raw) return null;
  const synced = await syncProofTemporalState(raw);
  return toPublicProof(synced);
}

export async function getProofBundleChildren(masterProofId: string): Promise<PublicProofRecord[]> {
  const storage = getProofStorage();
  const children = await storage.findChildProofs(masterProofId);
  const synced = await Promise.all(children.map((c) => syncProofTemporalState(c)));
  return synced.map(toPublicProof);
}

/**
 * Pillar 2A: Cascading Deletion Helper
 * Permanently wipes a proof, its hosted image, pHash chunks, transfer claims,
 * challenges, agent invites, and any attached gallery/agent child proofs.
 */
export async function deleteProofCascade(proofId: string): Promise<{
  deletedProofs: number;
  deletedClaims: number;
  deletedChallenges: number;
  deletedAgentInvites: number;
}> {
  const storage = getProofStorage();
  const children = await storage.findChildProofs(proofId);

  let deletedProofs = 0;
  let deletedClaims = 0;
  let deletedChallenges = 0;
  let deletedAgentInvites = 0;

  for (const child of children) {
    deletedClaims += await storage.deleteClaimsByProofId(child.proofId);
    deletedChallenges += await storage.deleteChallengesByProofId(child.proofId);
    deletedAgentInvites += await storage.deleteAgentInvitesByProofId(child.proofId);
    if (await storage.deleteProof(child.proofId)) {
      deletedProofs++;
    }
  }

  deletedClaims += await storage.deleteClaimsByProofId(proofId);
  deletedChallenges += await storage.deleteChallengesByProofId(proofId);
  deletedAgentInvites += await storage.deleteAgentInvitesByProofId(proofId);
  if (await storage.deleteProof(proofId)) {
    deletedProofs++;
  }

  return { deletedProofs, deletedClaims, deletedChallenges, deletedAgentInvites };
}

export interface EraseUserDataInput {
  items: Array<{ proofId: string; ownerSecret: string }>;
  vaultId?: string;
  vaultAuthToken?: string;
  anonymizeTransferredLabels?: boolean;
}

export interface EraseUserDataOutput {
  deletedProofs: number;
  deletedClaims: number;
  deletedChallenges: number;
  deletedAgentInvites: number;
  deletedVault: boolean;
  anonymizedHistoryCount: number;
  results: Array<{
    proofId: string;
    status: "deleted" | "anonymized_transferred" | "unauthorized" | "not_found";
  }>;
}

/**
 * Pillar 2A: Authenticated Cascading "Delete All My Data" (`POST /api/v1/proofs/erase`)
 */
export async function eraseUserData(input: EraseUserDataInput): Promise<EraseUserDataOutput> {
  const storage = getProofStorage();
  let deletedProofs = 0;
  let deletedClaims = 0;
  let deletedChallenges = 0;
  let deletedAgentInvites = 0;
  let anonymizedHistoryCount = 0;
  const results: EraseUserDataOutput["results"] = [];

  for (const item of input.items || []) {
    if (!item?.proofId || !item?.ownerSecret) continue;
    const existing = await storage.getProof(item.proofId);
    if (!existing) {
      results.push({ proofId: item.proofId, status: "not_found" });
      continue;
    }

    if (verifySecretHash(item.ownerSecret, existing.ownerSecretHash)) {
      const counts = await deleteProofCascade(item.proofId);
      deletedProofs += counts.deletedProofs;
      deletedClaims += counts.deletedClaims;
      deletedChallenges += counts.deletedChallenges;
      deletedAgentInvites += counts.deletedAgentInvites;
      results.push({ proofId: item.proofId, status: "deleted" });
      continue;
    }

    // If proof was already transferred to a buyer, NEVER delete the buyer's proof.
    // Optionally scrub the former seller's display name in transferHistory.
    const isPriorOwner =
      input.anonymizeTransferredLabels !== false &&
      Array.isArray(existing.priorOwnerHashes) &&
      existing.priorOwnerHashes.some((h) => verifySecretHash(item.ownerSecret, h));

    if (isPriorOwner) {
      const secretHash = hashSecret(item.ownerSecret);
      const updatedHistory = existing.transferHistory.map((entry, idx) => {
        const matchIdx = existing.priorOwnerHashes?.indexOf(secretHash) ?? -1;
        if (idx === matchIdx) {
          return { ...entry, fromLabel: "Former Owner" };
        }
        return entry;
      });
      const remainingPriorHashes = (existing.priorOwnerHashes || []).filter(
        (h) => h !== secretHash
      );
      await storage.saveProof({
        ...existing,
        transferHistory: updatedHistory,
        priorOwnerHashes: remainingPriorHashes,
      });
      anonymizedHistoryCount++;
      results.push({ proofId: item.proofId, status: "anonymized_transferred" });
      continue;
    }

    results.push({ proofId: item.proofId, status: "unauthorized" });
  }

  let deletedVault = false;
  if (input.vaultId && input.vaultAuthToken) {
    const vault = await storage.getVault(input.vaultId);
    if (vault && verifySecretHash(input.vaultAuthToken, vault.vaultAuthHash)) {
      deletedVault = await storage.deleteVault(input.vaultId);
    }
  }

  return {
    deletedProofs,
    deletedClaims,
    deletedChallenges,
    deletedAgentInvites,
    deletedVault,
    anonymizedHistoryCount,
    results,
  };
}

/**
 * Evaluates a matched ProofRecord (resolving Master Proof & Authorized Agent rules).
 */
async function evaluateMatchedRecord(
  rawRecord: ProofRecord,
  matchSource: "embedded_signature" | "phash_match" | "id_lookup",
  similarityPercent: number,
  hammingDistance: number,
  claimedSeller: string,
  queryPHash?: string
): Promise<VerifyResult> {
  const storage = getProofStorage();
  const record = await syncProofTemporalState(rawRecord);

  // Resolve authoritative Master Proof if this is a gallery-anchored or agent child proof
  const masterId = record.parentProofId || record.anchorProofId;
  let masterRecord: ProofRecord | null = null;
  if (masterId) {
    const rawMaster = await storage.getProof(masterId);
    if (rawMaster) {
      masterRecord = await syncProofTemporalState(rawMaster);
    }
  }

  const authoritative = masterRecord || record;
  const publicProof = toPublicProof(record);
  const publicMaster = masterRecord ? toPublicProof(masterRecord) : undefined;
  const signatureValid = verifySignedProof(record.signedProof);

  // 1. Stolen check (propagated from master)
  if (authoritative.status === "reported_stolen" || record.status === "reported_stolen") {
    return {
      verdict: "reported_stolen",
      headline: "Reported Stolen — Do Not Buy",
      summary: `The verified owner flagged "${authoritative.itemTitle}" as lost or stolen. Do not send deposits or meet with this seller.`,
      queryPHash,
      match: {
        proof: publicProof,
        masterProof: publicMaster,
        matchSource,
        signatureValid,
        similarityPercent,
        hammingDistance,
        sellerMismatch: false,
      },
    };
  }

  // 2. Disputed / Revoked-by-Challenge check (Pillar 4)
  if (
    authoritative.status === "disputed" ||
    record.status === "disputed" ||
    authoritative.status === "revoked_by_challenge" ||
    record.status === "revoked_by_challenge"
  ) {
    const isRevoked =
      authoritative.status === "revoked_by_challenge" ||
      record.status === "revoked_by_challenge";
    return {
      verdict: "disputed",
      headline: isRevoked
        ? "Proof Revoked — Failed Ownership Challenge"
        : "Ownership Disputed — Do Not Send Deposit",
      summary: isRevoked
        ? `Another party proved live physical possession of "${authoritative.itemTitle}" and this proof was automatically revoked.`
        : `Someone with live physical possession of "${authoritative.itemTitle}" has challenged this proof. Do not send any deposit until resolved.`,
      queryPHash,
      match: {
        proof: publicProof,
        masterProof: publicMaster,
        matchSource,
        signatureValid,
        similarityPercent,
        hammingDistance,
        sellerMismatch: false,
      },
    };
  }

  // 3. In-transit check
  if (authoritative.status === "in_transit" || record.status === "in_transit") {
    return {
      verdict: "in_transit",
      headline: "Item In Transit — Not Available For Sale",
      summary: `"${authoritative.itemTitle}" is locked in transit for an active delivery handover. Do not send a deposit or buy this listing from another post.`,
      queryPHash,
      match: {
        proof: publicProof,
        masterProof: publicMaster,
        matchSource,
        signatureValid,
        similarityPercent,
        hammingDistance,
        sellerMismatch: false,
      },
    };
  }

  // 4. Pillar 5: Agent child proof checks against Master Proof sale / revocation kill-switch
  if (record.parentProofId && record.authorizedAgentId && masterRecord) {
    const agentEntry = (masterRecord.authorizedAgents || []).find(
      (a) => a.agentId === record.authorizedAgentId
    );
    if (masterRecord.status === "transferred") {
      return {
        verdict: "stolen_or_reused",
        headline: "Item Already Sold — Agent Listing Closed",
        summary: `The owner sold and transferred "${masterRecord.itemTitle}". This broker listing is no longer active—do not send any deposit.`,
        queryPHash,
        match: {
          proof: publicProof,
          masterProof: publicMaster,
          matchSource,
          signatureValid,
          similarityPercent,
          hammingDistance,
          sellerMismatch: true,
        },
      };
    }

    if (!agentEntry || agentEntry.status !== "active") {
      return {
        verdict: "stolen_or_reused",
        headline: "Agent Authorization Revoked or Expired",
        summary: `The owner revoked or expired broker authorization for "${record.authorizedAgentLabel || "this agent"}" on "${masterRecord.itemTitle}".`,
        queryPHash,
        match: {
          proof: publicProof,
          masterProof: publicMaster,
          matchSource,
          signatureValid,
          similarityPercent,
          hammingDistance,
          sellerMismatch: true,
        },
      };
    }
  }

  // 5. Seller & Authorized Agent handle check (Pillar 5)
  let authorizedAgentMatch: AuthorizedAgentMatch | undefined;
  let sellerMismatch = false;

  const activeAgents = (authoritative.authorizedAgents || []).filter(
    (a) => a.status === "active" && new Date(a.expiresAt).getTime() > Date.now()
  );

  // If this photo was itself captured by an active authorized agent, surface broker transparency
  if (record.authorizedAgentId && masterRecord) {
    const ownAgent = activeAgents.find((a) => a.agentId === record.authorizedAgentId);
    if (ownAgent) {
      authorizedAgentMatch = {
        agentId: ownAgent.agentId,
        agentLabel: ownAgent.agentLabel,
        ownerLabel: masterRecord.ownerLabel,
        masterProofId: masterRecord.proofId,
        expiresAt: ownAgent.expiresAt,
      };
    }
  }

  if (claimedSeller.length > 0) {
    const matchesOwner = handlesMatch(claimedSeller, authoritative.ownerLabel);
    const matchingActiveAgent = activeAgents.find((a) =>
      handlesMatch(claimedSeller, a.agentLabel)
    );

    if (matchesOwner) {
      sellerMismatch = false;
    } else if (matchingActiveAgent) {
      sellerMismatch = false;
      authorizedAgentMatch = {
        agentId: matchingActiveAgent.agentId,
        agentLabel: matchingActiveAgent.agentLabel,
        ownerLabel: authoritative.ownerLabel,
        masterProofId: authoritative.proofId,
        expiresAt: matchingActiveAgent.expiresAt,
      };
    } else {
      // Check if claimed seller is a revoked/expired agent for clearer warning copy
      const formerAgent = (authoritative.authorizedAgents || []).find((a) =>
        handlesMatch(claimedSeller, a.agentLabel)
      );
      sellerMismatch = true;
      return {
        verdict: "stolen_or_reused",
        headline: formerAgent
          ? "Agent Authorization Revoked or Closed"
          : "Possible Stolen Listing Photo",
        summary: formerAgent
          ? `"${claimedSeller}" is no longer an authorized agent for "${authoritative.itemTitle}" (${formerAgent.status.replace(/_/g, " ")}).`
          : `This photo matches a verified Sahfee proof owned by "${authoritative.ownerLabel}", which does not match seller "${claimedSeller}".`,
        queryPHash,
        match: {
          proof: publicProof,
          masterProof: publicMaster,
          matchSource,
          signatureValid,
          similarityPercent,
          hammingDistance,
          sellerMismatch: true,
        },
      };
    }
  }

  if (authorizedAgentMatch) {
    return {
      verdict: "authentic",
      headline: `Verified Authorized Agent (${authorizedAgentMatch.agentLabel})`,
      summary: `Listed by authorized agent "${authorizedAgentMatch.agentLabel}" on behalf of verified owner "${authorizedAgentMatch.ownerLabel}".`,
      queryPHash,
      match: {
        proof: publicProof,
        masterProof: publicMaster,
        matchSource,
        signatureValid,
        similarityPercent,
        hammingDistance,
        sellerMismatch: false,
        authorizedAgentMatch,
      },
    };
  }

  const tierLabel =
    record.proofTier === "live_anchored"
      ? "Verified Physical Possession (Live-Anchored Gallery)"
      : "Verified Live Photo";

  return {
    verdict: "authentic",
    headline: tierLabel,
    summary:
      matchSource === "embedded_signature"
        ? "Cryptographic Ed25519 signature embedded in this photo is valid and matches an active Sahfee record."
        : record.proofTier === "live_anchored"
          ? "This gallery photo is cryptographically linked to a live physical anchor capture of the same item."
          : "This image matches a live-captured Sahfee proof in our registry.",
    queryPHash,
    match: {
      proof: publicProof,
      masterProof: publicMaster,
      matchSource,
      signatureValid,
      similarityPercent,
      hammingDistance,
      sellerMismatch,
    },
  };
}

export async function verifyInput(params: {
  imageDataUrl?: string;
  pHash?: string;
  query?: string;
  claimedSeller?: string;
}): Promise<VerifyResult> {
  const storage = getProofStorage();
  const claimedSeller = params.claimedSeller?.trim() || "";

  // 1. Image upload: first inspect invisible embedded Ed25519 proof, then fall back to pHash lookup
  if (params.imageDataUrl) {
    try {
      const { bytes } = parseImageDataUrl(params.imageDataUrl);
      const embedded = extractSignedProofFromJpeg(bytes);
      if (embedded && verifySignedProof(embedded)) {
        const stored = await storage.getProof(embedded.manifest.proofId);
        if (stored) {
          return evaluateMatchedRecord(
            stored,
            "embedded_signature",
            100,
            0,
            claimedSeller,
            embedded.manifest.pHash
          );
        }
      }
    } catch {
      // Non-JPEG or unparseable metadata; continue to pHash search
    }

    const computed = await computePHashFromDataUrl(params.imageDataUrl);
    const matches = await storage.findByPHash(computed.binary, 14);
    if (matches.length > 0) {
      const best = matches[0];
      return evaluateMatchedRecord(
        best.record,
        "phash_match",
        best.metrics.similarityPercent,
        best.metrics.distance,
        claimedSeller,
        computed.hex
      );
    }

    return {
      verdict: "unverified",
      headline: "Unverified Photo",
      summary:
        "No matching Sahfee live proof was found for this image. Ask the seller to snap a 5-second live verification photo before sending any deposit.",
      queryPHash: computed.hex,
    };
  }

  // 2. Direct client-computed pHash lookup
  if (params.pHash) {
    const cleanHex = params.pHash.trim().toLowerCase();
    const binary = hexToBinaryPHash(cleanHex);
    const matches = await storage.findByPHash(binary, 14);
    if (matches.length > 0) {
      const best = matches[0];
      return evaluateMatchedRecord(
        best.record,
        "phash_match",
        best.metrics.similarityPercent,
        best.metrics.distance,
        claimedSeller,
        cleanHex
      );
    }

    return {
      verdict: "unverified",
      headline: "Unverified Photo",
      summary:
        "No matching Sahfee live proof was found for this photo fingerprint. Ask the seller to verify physical possession on Sahfee.",
      queryPHash: cleanHex,
    };
  }

  // 3. Proof ID / URL / item title lookup
  if (params.query) {
    const found = await storage.searchByText(params.query);
    if (found.length > 0) {
      return evaluateMatchedRecord(
        found[0],
        "id_lookup",
        100,
        0,
        claimedSeller,
        found[0].pHashHex
      );
    }

    const recent = await storage.listProofs(5);
    return {
      verdict: "unverified",
      headline: "No Matching Proof Found",
      summary: `We could not find a Sahfee proof matching "${params.query.trim()}".`,
      suggestions: recent.map((r) => r.itemTitle),
    };
  }

  throw new Error("Provide 'imageDataUrl', 'pHash', or 'query' to verify.");
}

export async function createTransferClaim(params: {
  proofId: string;
  ownerSecret: string;
  ttlHours?: number;
  mode?: TransferMode;
  requirePin?: boolean;
  carrierName?: string;
  trackingRef?: string;
  buyerHint?: string;
}): Promise<{
  claim: PublicTransferClaim;
  claimUrl: string;
  proof: PublicProofRecord;
  deliveryPin?: string;
}> {
  const storage = getProofStorage();
  const rawRecord = await storage.getProof(params.proofId);
  if (!rawRecord) {
    throw new Error("Proof not found.");
  }

  const record = await syncProofTemporalState(rawRecord);

  if (record.status === "reported_stolen") {
    throw new Error("Items reported stolen cannot be transferred.");
  }
  if (record.status === "disputed" || record.status === "revoked_by_challenge") {
    throw new Error("Disputed or revoked proofs cannot be transferred until resolved.");
  }
  if (record.parentProofId) {
    throw new Error("Agent-attached photos cannot be transferred directly; only the owner can transfer the Master Proof.");
  }

  if (!params.ownerSecret || !verifySecretHash(params.ownerSecret, record.ownerSecretHash)) {
    throw new Error("Only the verified owner can create a transfer link for this proof.");
  }

  const mode: TransferMode = params.mode === "delivery" ? "delivery" : "in_person";
  const pinRequired = mode === "delivery" ? params.requirePin !== false : Boolean(params.requirePin);
  const defaultTtl = mode === "delivery" ? 168 : 48;
  const ttlMs = Math.min(336, Math.max(1, params.ttlHours ?? defaultTtl)) * 3600 * 1000;
  const now = new Date();
  const token = `${record.proofId}-${generateOpaqueToken(16)}`;

  let deliveryPin: string | undefined;
  let deliveryPinHash: string | undefined;
  if (pinRequired) {
    deliveryPin = generateDeliveryPin();
    deliveryPinHash = hashDeliveryPin(token, deliveryPin);
  }

  const claim: TransferClaim = {
    token,
    proofId: record.proofId,
    itemTitle: record.itemTitle,
    imageUrl: record.imageUrl,
    sellerLabel: record.ownerLabel,
    mode,
    pinRequired,
    deliveryPinHash,
    failedAttempts: 0,
    maxAttempts: 5,
    carrierName: params.carrierName?.trim().slice(0, 60) || undefined,
    trackingRef: params.trackingRef?.trim().slice(0, 80) || undefined,
    buyerHint: params.buyerHint?.trim().slice(0, 80) || undefined,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
  };

  let updatedRecord = record;
  if (mode === "delivery") {
    updatedRecord = {
      ...record,
      status: "in_transit",
    };
    await storage.saveProof(updatedRecord);
  }

  await storage.saveClaim(claim);

  return {
    claim: toPublicClaim(claim),
    claimUrl: `${getIssuerOrigin()}/claim/${token}`,
    proof: toPublicProof(updatedRecord),
    ...(deliveryPin ? { deliveryPin } : {}),
  };
}

export async function getTransferClaim(token: string): Promise<PublicTransferClaim | null> {
  const storage = getProofStorage();
  const claim = await storage.getClaim(token);
  if (!claim) return null;

  if (new Date(claim.expiresAt).getTime() < Date.now()) {
    await storage.deleteClaim(token);
    return null;
  }

  return toPublicClaim(claim);
}

export async function redeemTransferClaim(params: {
  token: string;
  buyerLabel?: string;
  deliveryPin?: string;
  newOwnerSecretHash?: string;
  secretSalt?: string;
}): Promise<{ proof: PublicProofRecord; newOwnerSecret?: string; closedAgentCount: number }> {
  const storage = getProofStorage();
  const claim = await storage.getClaim(params.token);
  if (!claim || new Date(claim.expiresAt).getTime() < Date.now()) {
    if (claim) await storage.deleteClaim(params.token);
    throw new Error("This transfer link is invalid, already used, or expired.");
  }

  if (claim.pinRequired && claim.deliveryPinHash) {
    const maxAttempts = claim.maxAttempts ?? 5;
    const failedAttempts = claim.failedAttempts ?? 0;

    if (failedAttempts >= maxAttempts) {
      await storage.deleteClaim(params.token);
      throw new Error(
        "Delivery PIN locked after too many failed attempts. Ask the seller or marketplace to issue a new handover."
      );
    }

    const suppliedPin = (params.deliveryPin || "").trim();
    if (
      !/^\d{6}$/.test(suppliedPin) ||
      !verifyDeliveryPinHash(claim.token, suppliedPin, claim.deliveryPinHash)
    ) {
      const nextFailed = failedAttempts + 1;
      if (nextFailed >= maxAttempts) {
        await storage.deleteClaim(params.token);
        throw new Error("Incorrect delivery PIN. Transfer locked after 5 failed attempts.");
      }
      await storage.saveClaim({ ...claim, failedAttempts: nextFailed });
      throw new Error(
        `Incorrect 6-digit delivery PIN. ${maxAttempts - nextFailed} attempt(s) remaining.`
      );
    }
  }

  const rawRecord = await storage.getProof(claim.proofId);
  if (!rawRecord) {
    throw new Error("Associated proof record was not found.");
  }

  const record = await syncProofTemporalState(rawRecord);
  if (record.status === "disputed" || record.status === "revoked_by_challenge") {
    throw new Error("This proof is currently disputed and cannot be transferred.");
  }

  const newBuyerLabel = (params.buyerLabel || claim.buyerHint || "Verified Buyer")
    .trim()
    .slice(0, 80);

  let newOwnerSecret: string | undefined;
  let newOwnerSecretHash: string;
  if (isValidSha256Hex(params.newOwnerSecretHash)) {
    newOwnerSecretHash = params.newOwnerSecretHash.trim().toLowerCase();
  } else {
    newOwnerSecret = generateOpaqueToken(24);
    newOwnerSecretHash = hashSecret(newOwnerSecret);
  }

  const transferredAt = new Date().toISOString();

  // Pillar 5 Automatic Sale Kill-Switch: close all authorized agents & agent child proofs
  let closedAgentCount = 0;
  const closedAgents = (record.authorizedAgents || []).map((agent) => {
    if (agent.status === "active") {
      closedAgentCount++;
      return { ...agent, status: "closed_by_sale" as const, revokedAt: transferredAt };
    }
    return agent;
  });

  const updated: ProofRecord = {
    ...record,
    status: "transferred",
    ownerId: `usr_${generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8)}`,
    ownerLabel: newBuyerLabel,
    ownerSecretHash: newOwnerSecretHash,
    secretSalt: params.secretSalt?.trim().slice(0, 64) || undefined,
    priorOwnerHashes: [...(record.priorOwnerHashes || []), record.ownerSecretHash],
    transferCount: record.transferCount + 1,
    transferHistory: [
      ...record.transferHistory,
      {
        fromLabel: record.ownerLabel,
        toLabel: newBuyerLabel,
        transferredAt,
        mode: claim.mode,
        carrierName: claim.carrierName,
        trackingRef: claim.trackingRef,
      },
    ],
    ...(closedAgents.length > 0 ? { authorizedAgents: closedAgents } : {}),
  };

  await storage.saveProof(updated);
  await storage.deleteClaim(params.token);
  await storage.deleteAgentInvitesByProofId(record.proofId);

  // Propagate ownership / closure to attached gallery children and agent children
  const children = await storage.findChildProofs(record.proofId);
  for (const child of children) {
    if (child.parentProofId === record.proofId) {
      // Agent-uploaded listing photo -> closed by sale
      await storage.saveProof({
        ...child,
        status: "transferred",
      });
    } else if (child.anchorProofId === record.proofId) {
      // Owner's live-anchored gallery photos -> transfer alongside master proof
      await storage.saveProof({
        ...child,
        status: "transferred",
        ownerId: updated.ownerId,
        ownerLabel: updated.ownerLabel,
        ownerSecretHash: updated.ownerSecretHash,
        secretSalt: updated.secretSalt,
        priorOwnerHashes: [...(child.priorOwnerHashes || []), child.ownerSecretHash],
      });
    }
  }

  return {
    proof: toPublicProof(updated),
    ...(newOwnerSecret ? { newOwnerSecret } : {}),
    closedAgentCount,
  };
}

export async function cancelTransferClaim(params: {
  token: string;
  ownerSecret: string;
}): Promise<{ proof: PublicProofRecord; cancelled: true }> {
  const storage = getProofStorage();
  const claim = await storage.getClaim(params.token);
  if (!claim) {
    throw new Error("Pending transfer not found or already completed.");
  }

  const record = await storage.getProof(claim.proofId);
  if (!record) {
    await storage.deleteClaim(params.token);
    throw new Error("Associated proof record not found.");
  }

  if (!params.ownerSecret || !verifySecretHash(params.ownerSecret, record.ownerSecretHash)) {
    throw new Error("Only the current verified owner can cancel a pending delivery transfer.");
  }

  await storage.deleteClaim(params.token);

  let updated = record;
  if (record.status === "in_transit") {
    updated = {
      ...record,
      status: "verified",
    };
    await storage.saveProof(updated);
  }

  return { proof: toPublicProof(updated), cancelled: true };
}

export async function reportProofStolen(params: {
  proofId: string;
  ownerSecret: string;
}): Promise<PublicProofRecord> {
  const storage = getProofStorage();
  const record = await storage.getProof(params.proofId);
  if (!record) {
    throw new Error("Proof not found.");
  }

  if (!verifySecretHash(params.ownerSecret, record.ownerSecretHash)) {
    throw new Error("Only the current verified owner can report this item stolen.");
  }

  const updated: ProofRecord = {
    ...record,
    status: "reported_stolen",
  };
  await storage.saveProof(updated);
  await storage.deleteClaimsByProofId(record.proofId);
  await storage.deleteAgentInvitesByProofId(record.proofId);

  const children = await storage.findChildProofs(record.proofId);
  for (const child of children) {
    await storage.saveProof({ ...child, status: "reported_stolen" });
  }

  return toPublicProof(updated);
}

// ============================================================================
// Pillar 4: Automated Live Challenge & 24-Hour Counter-Challenge Protocol
// ============================================================================

export async function initiateLiveChallenge(params: {
  proofId: string;
  purpose?: "dispute" | "counter_dispute";
}): Promise<LiveChallenge> {
  const storage = getProofStorage();
  const raw = await storage.getProof(params.proofId);
  if (!raw) {
    throw new Error("Proof not found.");
  }

  const target = await syncProofTemporalState(raw);
  const purpose = params.purpose === "counter_dispute" ? "counter_dispute" : "dispute";

  if (purpose === "dispute") {
    if (target.status === "revoked_by_challenge") {
      throw new Error("This proof has already been revoked by a live ownership challenge.");
    }
    if (target.status === "reported_stolen") {
      throw new Error("Items reported stolen are already flagged and locked.");
    }
  } else {
    if (target.status !== "disputed") {
      throw new Error("Only an actively disputed proof can receive an owner counter-challenge.");
    }
  }

  const now = new Date();
  const promptText = CHALLENGE_PROMPTS[Math.floor(Math.random() * CHALLENGE_PROMPTS.length)];
  const challenge: LiveChallenge = {
    challengeId: generateShortId("chl"),
    targetProofId: target.proofId,
    nonceCode: generateChallengeNonce(),
    promptText,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + LIVE_CHALLENGE_TTL_MS).toISOString(),
    purpose,
  };

  await storage.saveChallenge(challenge);
  return challenge;
}

export async function submitLiveChallenge(params: {
  proofId: string;
  challengeId: string;
  imageDataUrl: string;
  pHashHex?: string;
  liveness?: Partial<LivenessSummary>;
  visualDescriptor?: VisualDescriptor;
  originalImageDataUrl?: string;
  ownerLabel?: string;
  ownerSecretHash?: string;
  secretSalt?: string;
}): Promise<{
  disputedProof: PublicProofRecord;
  challengerProof: PublicProofRecord;
  challengerOwnerSecret?: string;
  similarityScore: number;
  originalityWin: boolean;
}> {
  const storage = getProofStorage();
  const challenge = await storage.getChallenge(params.challengeId);
  if (
    !challenge ||
    challenge.consumed ||
    challenge.targetProofId !== params.proofId ||
    challenge.purpose !== "dispute" ||
    new Date(challenge.expiresAt).getTime() < Date.now()
  ) {
    throw new Error("Live challenge session has expired or is invalid. Start a fresh 3-minute challenge.");
  }

  const rawTarget = await storage.getProof(params.proofId);
  if (!rawTarget) {
    throw new Error("Target proof not found.");
  }
  const target = await syncProofTemporalState(rawTarget);

  const livenessScore = Number(params.liveness?.score ?? 0);
  const screenPassed = params.liveness?.screenCheckPassed === true;
  if (!screenPassed || livenessScore < 85) {
    throw new Error(
      "Live Challenge requires a live camera capture with passive liveness score >= 85 and no screen glare."
    );
  }

  const challengerPHashHex =
    params.pHashHex && /^[0-9a-fA-F]{16}$/.test(params.pHashHex.trim())
      ? params.pHashHex.trim().toLowerCase()
      : (await computePHashFromDataUrl(params.imageDataUrl)).hex;

  // Verify visual object consistency against target proof (blocks remote griefing/trolling)
  const matchEval = evaluateVisualAnchorMatch({
    anchorDescriptor: target.visualDescriptor,
    candidateDescriptor: params.visualDescriptor,
    anchorPHash: target.pHashHex,
    candidatePHash: challengerPHashHex,
  });

  if (target.visualDescriptor && isValidVisualDescriptor(params.visualDescriptor) && matchEval.verdict === "mismatch") {
    throw new Error(
      `Your live capture does not visually match "${target.itemTitle}" (${matchEval.scorePercent}% match). Frame the physical item clearly and try again.`
    );
  }

  // Optional Forensic Originality scoring (higher-resolution uncropped original file)
  let originalityWin = false;
  if (params.originalImageDataUrl) {
    try {
      const { bytes: origBytes } = parseImageDataUrl(params.originalImageDataUrl);
      const challengerDims = parseImageDimensions(origBytes);
      const targetDims =
        target.imageWidth && target.imageHeight
          ? { width: target.imageWidth, height: target.imageHeight }
          : null;
      originalityWin = evaluateOriginalityAdvantage({ challengerDims, targetDims });
    } catch {
      originalityWin = false;
    }
  }

  // Create challenger's verified live proof
  const challengerRes = await createVerifiedProof({
    itemTitle: target.itemTitle,
    imageDataUrl: params.imageDataUrl,
    pHashHex: challengerPHashHex,
    ownerLabel: params.ownerLabel || "Verified Challenger",
    liveness: {
      score: livenessScore,
      method: `Live Challenge (${challenge.nonceCode})`,
      screenCheckPassed: true,
      verifiedAt: new Date().toISOString(),
    },
    visualDescriptor: params.visualDescriptor,
    ownerSecretHash: params.ownerSecretHash,
    secretSalt: params.secretSalt,
  });

  const now = new Date();
  const updatedTarget: ProofRecord = {
    ...target,
    status: "disputed",
    dispute: {
      challengeId: challenge.challengeId,
      challengerProofId: challengerRes.proof.proofId,
      openedAt: now.toISOString(),
      counterDeadlineAt: new Date(now.getTime() + COUNTER_CHALLENGE_WINDOW_MS).toISOString(),
      similarityScore: Math.max(matchEval.scorePercent, 35),
      originalityWin,
      resolution: "pending_counter",
    },
  };

  await storage.saveProof(updatedTarget);
  await storage.deleteChallenge(challenge.challengeId);
  await storage.deleteClaimsByProofId(target.proofId);

  return {
    disputedProof: toPublicProof(updatedTarget),
    challengerProof: challengerRes.proof,
    ...(challengerRes.ownerSecret ? { challengerOwnerSecret: challengerRes.ownerSecret } : {}),
    similarityScore: updatedTarget.dispute!.similarityScore,
    originalityWin,
  };
}

export async function counterLiveChallenge(params: {
  proofId: string;
  challengeId: string;
  ownerSecret: string;
  imageDataUrl: string;
  pHashHex?: string;
  liveness?: Partial<LivenessSummary>;
  visualDescriptor?: VisualDescriptor;
}): Promise<{ proof: PublicProofRecord; resolved: true }> {
  const storage = getProofStorage();
  const challenge = await storage.getChallenge(params.challengeId);
  if (
    !challenge ||
    challenge.consumed ||
    challenge.targetProofId !== params.proofId ||
    challenge.purpose !== "counter_dispute" ||
    new Date(challenge.expiresAt).getTime() < Date.now()
  ) {
    throw new Error("Counter-challenge session expired or invalid. Start a fresh session.");
  }

  const rawTarget = await storage.getProof(params.proofId);
  if (!rawTarget) {
    throw new Error("Proof not found.");
  }
  const target = await syncProofTemporalState(rawTarget);

  if (target.status !== "disputed" || !target.dispute) {
    throw new Error("This proof is no longer in an active dispute window.");
  }

  if (!verifySecretHash(params.ownerSecret, target.ownerSecretHash)) {
    throw new Error("Only the original proof holder can submit a counter-challenge.");
  }

  const livenessScore = Number(params.liveness?.score ?? 0);
  const screenPassed = params.liveness?.screenCheckPassed === true;
  if (!screenPassed || livenessScore < 85) {
    throw new Error(
      "Counter-challenge requires a live camera photo passing passive liveness (>= 85, no screen glare)."
    );
  }

  const counterPHash =
    params.pHashHex && /^[0-9a-fA-F]{16}$/.test(params.pHashHex.trim())
      ? params.pHashHex.trim().toLowerCase()
      : (await computePHashFromDataUrl(params.imageDataUrl)).hex;

  if (target.visualDescriptor && isValidVisualDescriptor(params.visualDescriptor)) {
    const evalMatch = evaluateVisualAnchorMatch({
      anchorDescriptor: target.visualDescriptor,
      candidateDescriptor: params.visualDescriptor,
      anchorPHash: target.pHashHex,
      candidatePHash: counterPHash,
    });
    if (evalMatch.verdict === "mismatch") {
      throw new Error(
        `Counter-challenge photo does not visually match "${target.itemTitle}" (${evalMatch.scorePercent}% match).`
      );
    }
  }

  const updated: ProofRecord = {
    ...target,
    status: "verified",
    dispute: {
      ...target.dispute,
      resolution: "cleared_by_owner",
      resolvedAt: new Date().toISOString(),
    },
  };

  await storage.saveProof(updated);
  await storage.deleteChallenge(challenge.challengeId);

  return { proof: toPublicProof(updated), resolved: true };
}

// ============================================================================
// Pillar 5: Authorized Agent Delegation Under a Single Master Proof
// ============================================================================

export async function createAuthorizedAgent(params: {
  proofId: string;
  ownerSecret: string;
  agentLabel: string;
  ttlDays?: number;
  canAttachOwnPhotos?: boolean;
}): Promise<{
  agent: AuthorizedAgent;
  token: string;
  agentPortalUrl: string;
  proof: PublicProofRecord;
}> {
  const storage = getProofStorage();
  const raw = await storage.getProof(params.proofId);
  if (!raw) {
    throw new Error("Master proof not found.");
  }
  const record = await syncProofTemporalState(raw);

  if (record.parentProofId || record.anchorProofId) {
    throw new Error("Agents can only be authorized on a Master Proof.");
  }
  if (record.status !== "verified") {
    throw new Error(`Cannot authorize agents while proof status is "${record.status}".`);
  }
  if (!verifySecretHash(params.ownerSecret, record.ownerSecretHash)) {
    throw new Error("Only the verified owner can authorize agents for this proof.");
  }

  const cleanLabel = params.agentLabel.trim().slice(0, 80);
  if (!cleanLabel) {
    throw new Error("Provide the agent's name or marketplace handle.");
  }

  const ttlDays = Math.min(
    MAX_AGENT_TTL_DAYS,
    Math.max(1, Number(params.ttlDays ?? DEFAULT_AGENT_TTL_DAYS))
  );
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const agentId = generateShortId("agt");
  const token = `agt_${record.proofId}_${generateOpaqueToken(16)}`;

  const agent: AuthorizedAgent = {
    agentId,
    agentLabel: cleanLabel,
    canAttachOwnPhotos: params.canAttachOwnPhotos !== false,
    status: "active",
    createdAt: now.toISOString(),
    expiresAt,
    attachedProofIds: [],
  };

  const updated: ProofRecord = {
    ...record,
    authorizedAgents: [...(record.authorizedAgents || []), agent],
  };

  const invite: AgentInvite = {
    token,
    proofId: record.proofId,
    agentId,
    agentLabel: cleanLabel,
    ownerLabel: record.ownerLabel,
    itemTitle: record.itemTitle,
    canAttachOwnPhotos: agent.canAttachOwnPhotos,
    createdAt: now.toISOString(),
    expiresAt,
  };

  await storage.saveProof(updated);
  await storage.saveAgentInvite(invite);

  return {
    agent,
    token,
    agentPortalUrl: `${getIssuerOrigin()}/agent/${token}`,
    proof: toPublicProof(updated),
  };
}

export async function revokeAuthorizedAgent(params: {
  proofId: string;
  ownerSecret: string;
  agentId: string;
}): Promise<{ proof: PublicProofRecord; revokedAgentId: string }> {
  const storage = getProofStorage();
  const raw = await storage.getProof(params.proofId);
  if (!raw) {
    throw new Error("Proof not found.");
  }
  const record = await syncProofTemporalState(raw);

  if (!verifySecretHash(params.ownerSecret, record.ownerSecretHash)) {
    throw new Error("Only the verified owner can revoke an authorized agent.");
  }

  const agents = record.authorizedAgents || [];
  const targetAgent = agents.find((a) => a.agentId === params.agentId);
  if (!targetAgent) {
    throw new Error("Authorized agent not found on this proof.");
  }

  const revokedAt = new Date().toISOString();
  const nextAgents = agents.map((a) =>
    a.agentId === params.agentId ? { ...a, status: "revoked" as const, revokedAt } : a
  );

  const updated: ProofRecord = {
    ...record,
    authorizedAgents: nextAgents,
  };

  await storage.saveProof(updated);
  await storage.deleteAgentInvitesByAgentId(record.proofId, params.agentId);

  // Close all child proofs uploaded by this revoked agent
  for (const childId of targetAgent.attachedProofIds || []) {
    const child = await storage.getProof(childId);
    if (child) {
      await storage.saveProof({ ...child, status: "transferred" });
    }
  }

  return { proof: toPublicProof(updated), revokedAgentId: params.agentId };
}

export async function getAgentPortalContext(token: string): Promise<{
  invite: AgentInvite;
  agent: AuthorizedAgent;
  masterProof: PublicProofRecord;
  masterGallery: PublicProofRecord[];
  agentPhotos: PublicProofRecord[];
  isActive: boolean;
} | null> {
  const storage = getProofStorage();
  const invite = await storage.getAgentInvite(token);
  if (!invite) return null;

  const rawMaster = await storage.getProof(invite.proofId);
  if (!rawMaster) return null;
  const master = await syncProofTemporalState(rawMaster);

  const agent = (master.authorizedAgents || []).find((a) => a.agentId === invite.agentId);
  if (!agent) return null;

  const children = await storage.findChildProofs(master.proofId);
  const masterGallery = children
    .filter((c) => c.anchorProofId === master.proofId)
    .map(toPublicProof);
  const agentPhotos = children
    .filter((c) => c.parentProofId === master.proofId && c.authorizedAgentId === agent.agentId)
    .map(toPublicProof);

  const isActive =
    master.status === "verified" &&
    agent.status === "active" &&
    new Date(agent.expiresAt).getTime() > Date.now();

  return {
    invite,
    agent,
    masterProof: toPublicProof(master),
    masterGallery,
    agentPhotos,
    isActive,
  };
}

export async function attachAgentLivePhoto(params: {
  token: string;
  imageDataUrl: string;
  pHashHex?: string;
  liveness?: Partial<LivenessSummary>;
  visualDescriptor?: VisualDescriptor;
  caption?: string;
}): Promise<CreateProofOutput> {
  const storage = getProofStorage();
  const ctx = await getAgentPortalContext(params.token);
  if (!ctx) {
    throw new Error("Agent authorization link is invalid or has been revoked.");
  }
  if (!ctx.isActive) {
    throw new Error(
      `This agent authorization is no longer active (Master status: ${ctx.masterProof.status}, Agent status: ${ctx.agent.status}).`
    );
  }
  if (!ctx.agent.canAttachOwnPhotos) {
    throw new Error("The owner only authorized sharing existing photos on this link.");
  }

  const livenessScore = Number(params.liveness?.score ?? 96);
  if (params.liveness?.screenCheckPassed === false || livenessScore < 80) {
    throw new Error("Agent photos must pass live camera verification (no screen glare).");
  }

  const rawMaster = await storage.getProof(ctx.masterProof.proofId);
  if (!rawMaster) {
    throw new Error("Master proof not found.");
  }

  const labelTitle = params.caption?.trim()
    ? `${rawMaster.itemTitle} — ${params.caption.trim().slice(0, 48)}`
    : `${rawMaster.itemTitle} (Agent View)`;

  // Agent child proof inherits Master Proof's ownerSecretHash so ONLY the owner controls/deletes/closes it
  const result = await createVerifiedProof({
    itemTitle: labelTitle,
    imageDataUrl: params.imageDataUrl,
    pHashHex: params.pHashHex,
    ownerLabel: rawMaster.ownerLabel,
    ownerSecretHash: rawMaster.ownerSecretHash,
    ownerIdOverride: rawMaster.ownerId,
    liveness: {
      score: livenessScore,
      method: `Authorized Agent Live Capture (${ctx.agent.agentLabel})`,
      screenCheckPassed: true,
      verifiedAt: params.liveness?.verifiedAt || new Date().toISOString(),
    },
    visualDescriptor: params.visualDescriptor,
    privacyMode: rawMaster.privacyMode,
    proofTier: "live",
    parentProofId: rawMaster.proofId,
    authorizedAgentId: ctx.agent.agentId,
    authorizedAgentLabel: ctx.agent.agentLabel,
  });

  // Append child proof ID to the agent's record on Master Proof
  const updatedAgents = (rawMaster.authorizedAgents || []).map((a) =>
    a.agentId === ctx.agent.agentId
      ? { ...a, attachedProofIds: [...(a.attachedProofIds || []), result.proof.proofId] }
      : a
  );
  await storage.saveProof({ ...rawMaster, authorizedAgents: updatedAgents });

  return result;
}

// ============================================================================
// Pillar 3: Zero-Knowledge Encrypted Passkey / Recovery Vault Storage
// ============================================================================

export async function upsertEncryptedVault(params: {
  vaultId: string;
  vaultAuthToken: string;
  ciphertext: string;
  iv: string;
  passkeyCredentialId?: string;
  passkeyPrfSalt?: string;
  wrappedMasterKey?: string;
  wrappedMasterKeyIv?: string;
}): Promise<PublicVaultRecord> {
  const storage = getProofStorage();
  const cleanId = params.vaultId.trim();
  if (!/^vlt_[a-zA-Z0-9_-]{8,48}$/.test(cleanId)) {
    throw new Error("Invalid vaultId format.");
  }
  if (!params.vaultAuthToken || params.vaultAuthToken.length < 16) {
    throw new Error("Missing or weak vaultAuthToken.");
  }
  if (!params.ciphertext || !params.iv) {
    throw new Error("Missing encrypted vault ciphertext or iv.");
  }
  if (params.ciphertext.length > 512 * 1024) {
    throw new Error("Encrypted vault payload exceeds 512 KB limit.");
  }

  const existing = await storage.getVault(cleanId);
  if (existing && !verifySecretHash(params.vaultAuthToken, existing.vaultAuthHash)) {
    throw new Error("Unauthorized vault update.");
  }

  const record: EncryptedVaultRecord = {
    vaultId: cleanId,
    vaultAuthHash: existing ? existing.vaultAuthHash : hashSecret(params.vaultAuthToken),
    ciphertext: params.ciphertext,
    iv: params.iv,
    passkeyCredentialId: params.passkeyCredentialId ?? existing?.passkeyCredentialId,
    passkeyPrfSalt: params.passkeyPrfSalt ?? existing?.passkeyPrfSalt,
    wrappedMasterKey: params.wrappedMasterKey ?? existing?.wrappedMasterKey,
    wrappedMasterKeyIv: params.wrappedMasterKeyIv ?? existing?.wrappedMasterKeyIv,
    version: (existing?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  };

  await storage.saveVault(record);
  return toPublicVault(record);
}

export async function getEncryptedVault(vaultId: string): Promise<PublicVaultRecord | null> {
  const storage = getProofStorage();
  const vault = await storage.getVault(vaultId.trim());
  return vault ? toPublicVault(vault) : null;
}

export async function deleteEncryptedVault(params: {
  vaultId: string;
  vaultAuthToken: string;
}): Promise<boolean> {
  const storage = getProofStorage();
  const existing = await storage.getVault(params.vaultId.trim());
  if (!existing) return false;
  if (!verifySecretHash(params.vaultAuthToken, existing.vaultAuthHash)) {
    throw new Error("Unauthorized vault deletion.");
  }
  return storage.deleteVault(params.vaultId.trim());
}

// =============================================================================
// CROSS-DEVICE DESKTOP-TO-MOBILE QR HANDOFF CAPTURE SESSIONS
// =============================================================================

export interface CreateCaptureSessionInput {
  itemTitle?: string;
  ownerLabel?: string;
  marketplaceName?: string;
  ttlMinutes?: number;
  pendingPhotos?: CaptureSessionPendingPhoto[];
}

export interface CreateCaptureSessionOutput {
  session: CaptureSession;
  deepLinkUrl: string;
  handoffUrl: string;
}

export async function createCaptureSession(
  input: CreateCaptureSessionInput
): Promise<CreateCaptureSessionOutput> {
  const storage = getProofStorage();
  const now = Date.now();
  const ttlMinutes = Math.min(30, Math.max(2, Number(input.ttlMinutes ?? 10)));
  const sessionId = generateShortId("ses");

  const sanitizedPhotos: CaptureSessionPendingPhoto[] = [];
  for (const photo of (input.pendingPhotos || []).slice(0, MAX_GALLERY_PHOTOS_PER_ANCHOR)) {
    const cleanHex = typeof photo.pHashHex === "string" ? photo.pHashHex.trim().toLowerCase() : "";
    if (!/^[0-9a-f]{16}$/.test(cleanHex)) continue;
    sanitizedPhotos.push({
      pHashHex: cleanHex,
      sha256:
        typeof photo.sha256 === "string" && /^[0-9a-fA-F]{64}$/.test(photo.sha256.trim())
          ? photo.sha256.trim().toLowerCase()
          : undefined,
      visualDescriptor: isValidVisualDescriptor(photo.visualDescriptor)
        ? photo.visualDescriptor
        : undefined,
      label: typeof photo.label === "string" ? photo.label.trim().slice(0, 80) : undefined,
    });
  }

  const session: CaptureSession = {
    sessionId,
    itemTitle: (input.itemTitle || "Verified Item").trim().slice(0, 120),
    ownerLabel: (input.ownerLabel || "Verified Seller").trim().slice(0, 80),
    marketplaceName: input.marketplaceName?.trim().slice(0, 60) || undefined,
    pendingPhotos: sanitizedPhotos,
    status: "pending",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMinutes * 60 * 1000).toISOString(),
  };

  await storage.saveCaptureSession(session);
  const origin = getIssuerOrigin();
  const deepLinkUrl = `sahfee://session?id=${encodeURIComponent(sessionId)}&api=${encodeURIComponent(origin)}`;
  const handoffUrl = `${origin}/verify?session=${encodeURIComponent(sessionId)}`;

  return { session, deepLinkUrl, handoffUrl };
}

export async function getCaptureSessionById(sessionId: string): Promise<CaptureSession | null> {
  const storage = getProofStorage();
  const cleanId = sessionId.trim();
  if (!cleanId) return null;
  const session = await storage.getCaptureSession(cleanId);
  if (!session) return null;

  if (session.status === "pending" && new Date(session.expiresAt).getTime() <= Date.now()) {
    const expired: CaptureSession = { ...session, status: "expired" };
    await storage.saveCaptureSession(expired);
    return expired;
  }

  return session;
}

export interface CompleteCaptureSessionInput {
  anchor: {
    imageDataUrl: string;
    pHashHex?: string;
    liveness?: Partial<LivenessSummary>;
    visualDescriptor?: VisualDescriptor;
  };
  ownerLabel?: string;
  ownerSecretHash?: string;
  secretSalt?: string;
  privacyMode?: PrivacyMode;
}

export interface CompleteCaptureSessionOutput {
  session: CaptureSession;
  masterProof: PublicProofRecord;
  attachedProofs: PublicProofRecord[];
  ownerSecret?: string;
  proofUrl: string;
  selfVerifyingImageDataUrl: string;
}

export async function completeCaptureSession(
  sessionId: string,
  input: CompleteCaptureSessionInput
): Promise<CompleteCaptureSessionOutput> {
  const storage = getProofStorage();
  const session = await getCaptureSessionById(sessionId);
  if (!session) {
    throw new Error("Capture session not found.");
  }
  if (session.status === "expired") {
    throw new Error("This desktop verification QR has expired. Generate a new QR code on your computer.");
  }
  if (session.status === "completed") {
    throw new Error("This desktop verification session has already been completed.");
  }

  if (!input.anchor?.imageDataUrl) {
    throw new Error("A live anchor camera photo is required to complete this handoff session.");
  }

  const livenessScore = Number(input.anchor.liveness?.score ?? 98.5);
  if (livenessScore < 85 || input.anchor.liveness?.screenCheckPassed === false) {
    throw new Error(
      "Live anchor camera check did not pass. Aim directly at the physical item (not a screen)."
    );
  }

  const resolvedOwnerLabel = (input.ownerLabel || session.ownerLabel || "Verified Seller")
    .trim()
    .slice(0, 80);
  const privacyMode: PrivacyMode = input.privacyMode === "standard" ? "standard" : "hash_only";
  const bundleId = session.pendingPhotos.length > 0 ? generateShortId("bnd") : undefined;

  // 1. Create the live-captured Master Anchor Proof
  const masterCreated = await createVerifiedProof({
    itemTitle: session.itemTitle,
    imageDataUrl: input.anchor.imageDataUrl,
    pHashHex: input.anchor.pHashHex,
    ownerLabel: resolvedOwnerLabel,
    privacyMode,
    ownerSecretHash: input.ownerSecretHash,
    secretSalt: input.secretSalt,
    visualDescriptor: input.anchor.visualDescriptor,
    proofTier: session.pendingPhotos.length > 0 ? "live_anchored" : "live",
    bundleId,
    liveness: {
      score: livenessScore,
      method: input.anchor.liveness?.method || "Sahfee Android QR Handoff Live Anchor",
      screenCheckPassed: true,
      verifiedAt: input.anchor.liveness?.verifiedAt || new Date().toISOString(),
    },
  });

  // 2. Anchor any pending desktop gallery photo fingerprints under the Master Proof (zero raw image storage)
  const masterRecord = await storage.getProof(masterCreated.proof.proofId);
  const attachedProofs: PublicProofRecord[] = [];
  let rejectedCount = 0;
  let totalSimilarity = 0;

  if (masterRecord && session.pendingPhotos.length > 0) {
    const anchorDescriptor = isValidVisualDescriptor(input.anchor.visualDescriptor)
      ? input.anchor.visualDescriptor
      : undefined;

    for (let i = 0; i < session.pendingPhotos.length; i++) {
      const pending = session.pendingPhotos[i];
      const pHashHex = pending.pHashHex.toLowerCase();
      const pHashBinary = hexToBinaryPHash(pHashHex);

      // Skip if identical pHash already exists from the master or another proof
      const existingDup = await storage.findByPHash(pHashBinary, 2);
      const activeDup = existingDup.find((m) => m.record.status !== "revoked_by_challenge");
      if (activeDup) {
        if (activeDup.record.proofId === masterRecord.proofId) {
          totalSimilarity += 100;
          continue;
        }
        rejectedCount++;
        continue;
      }

      let similarityScore = 88;
      let matchTag: "strong_match" | "detail_angle" = "strong_match";
      if (anchorDescriptor && isValidVisualDescriptor(pending.visualDescriptor)) {
        const evalResult = evaluateVisualAnchorMatch({
          anchorDescriptor,
          candidateDescriptor: pending.visualDescriptor,
          anchorPHash: masterRecord.pHashBinary,
          candidatePHash: pHashBinary,
        });
        if (evalResult.verdict === "mismatch") {
          rejectedCount++;
          continue;
        }
        similarityScore = evalResult.scorePercent;
        matchTag = evalResult.verdict === "strong_match" ? "strong_match" : "detail_angle";
      }

      const childId = generateShortProofId();
      const capturedAt = new Date().toISOString();
      const childSha =
        pending.sha256 ||
        computeImageSha256(Buffer.from(`${masterRecord.proofId}:${pHashHex}:${i}`, "utf-8"));
      const childTitle = pending.label
        ? `${session.itemTitle} (${pending.label})`
        : `${session.itemTitle} (Photo ${i + 1})`;

      const signedChild = signProofManifest({
        proofId: childId,
        capturedAt,
        sha256: childSha,
        pHash: pHashHex,
        itemTitle: childTitle,
        livenessScore: Math.round(masterRecord.liveness.score),
      });

      const childRecord: ProofRecord = {
        proofId: childId,
        itemTitle: childTitle,
        imageUrl: "",
        mimeType: "image/jpeg",
        sha256: childSha,
        pHashHex,
        pHashBinary,
        capturedAt,
        status: "verified",
        liveness: masterRecord.liveness,
        ownerId: masterRecord.ownerId,
        ownerLabel: masterRecord.ownerLabel,
        ownerSecretHash: masterRecord.ownerSecretHash,
        secretSalt: masterRecord.secretSalt,
        transferCount: 0,
        transferHistory: [],
        signedProof: signedChild,
        proofTier: "live_anchored",
        privacyMode: "hash_only",
        imageStored: false,
        anchorProofId: masterRecord.proofId,
        bundleId,
        anchorSimilarityScore: similarityScore,
        anchorMatchTag: matchTag,
        visualDescriptor: pending.visualDescriptor,
      };

      await storage.saveProof(childRecord);
      attachedProofs.push(toPublicProof(childRecord));
      totalSimilarity += similarityScore;
    }

    if (attachedProofs.length > 0) {
      const updatedMaster: ProofRecord = {
        ...masterRecord,
        attachedProofIds: attachedProofs.map((p) => p.proofId),
      };
      await storage.saveProof(updatedMaster);
      masterCreated.proof = toPublicProof(updatedMaster);
    }
  }

  const matchedCount = attachedProofs.length;
  const averageSimilarity =
    matchedCount > 0 ? Math.round(totalSimilarity / matchedCount) : 100;

  const completedSession: CaptureSession = {
    ...session,
    ownerLabel: resolvedOwnerLabel,
    status: "completed",
    completedAt: new Date().toISOString(),
    masterProofId: masterCreated.proof.proofId,
    attachedProofIds: attachedProofs.map((p) => p.proofId),
    proofUrl: masterCreated.proofUrl,
    masterProof: masterCreated.proof,
    attachedProofs,
    matchSummary: {
      matchedCount,
      rejectedCount,
      averageSimilarity,
    },
  };

  await storage.saveCaptureSession(completedSession);

  return {
    session: completedSession,
    masterProof: masterCreated.proof,
    attachedProofs,
    ...(masterCreated.ownerSecret ? { ownerSecret: masterCreated.ownerSecret } : {}),
    proofUrl: masterCreated.proofUrl,
    selfVerifyingImageDataUrl: masterCreated.selfVerifyingImageDataUrl,
  };
}
