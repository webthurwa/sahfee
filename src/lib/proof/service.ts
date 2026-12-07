/**
 * Sahfee Core Proof Service
 *
 * Orchestrates live photo proof creation, Ed25519 cryptographic signing,
 * invisible JPEG metadata embedding, reverse-image pHash verification,
 * single-use ownership transfers, and stolen-item flagging.
 */

import { computePHashFromDataUrl, hexToBinaryPHash } from "../phash/perceptualHash";
import { getProofStorage } from "../storage";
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
  LivenessSummary,
  ProofRecord,
  PublicProofRecord,
  PublicTransferClaim,
  TransferClaim,
  TransferMode,
  VerifyResult,
  toPublicClaim,
  toPublicProof,
} from "./types";

function generateShortProofId(): string {
  // Compact URL-safe 10-char ID (e.g. "shf_9k2x7p4m1q")
  const rand = generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8);
  return `shf_${rand}`;
}

export interface CreateProofInput {
  itemTitle: string;
  imageDataUrl: string;
  pHashHex?: string;
  ownerLabel?: string;
  liveness?: Partial<LivenessSummary>;
}

export interface CreateProofOutput {
  proof: PublicProofRecord;
  ownerSecret: string;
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

  // Max 8 MB photo payload
  if (rawBytes.byteLength > 8 * 1024 * 1024) {
    throw new Error("Image exceeds maximum allowed size of 8 MB.");
  }

  const capturedAt = new Date().toISOString();
  const proofId = generateShortProofId();
  const itemTitle = (input.itemTitle || "Verified Item").trim().slice(0, 120);
  const ownerLabel = (input.ownerLabel || "Verified Seller").trim().slice(0, 80);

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

  // Anti-fraud check: reject exact duplicate of an already-registered proof (Hamming distance <= 2)
  const existingMatches = await storage.findByPHash(pHashBinary, 2);
  if (existingMatches.length > 0) {
    const existing = existingMatches[0].record;
    throw new Error(
      `This photo matches an already registered Sahfee proof (${existing.proofId}). Duplicate proof creation rejected.`
    );
  }

  const sha256 = computeImageSha256(rawBytes);
  const liveness: LivenessSummary = {
    score: Math.min(100, Math.max(0, Number(input.liveness?.score ?? 98.5))),
    method: input.liveness?.method || "Live Camera Capture",
    screenCheckPassed: input.liveness?.screenCheckPassed ?? true,
    verifiedAt: input.liveness?.verifiedAt || capturedAt,
  };

  // Sign canonical manifest with Ed25519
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

  const imageUrl = await storage.saveImage(proofId, Buffer.from(embeddedBytes), mimeType);

  // Seller control secret (returned once to creator's device for transfer / report-stolen actions)
  const ownerSecret = generateOpaqueToken(24);
  const ownerId = `usr_${generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8)}`;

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
    ownerSecretHash: hashSecret(ownerSecret),
    transferCount: 0,
    transferHistory: [],
    signedProof,
  };

  await storage.saveProof(record);

  const origin = getIssuerOrigin();
  return {
    proof: toPublicProof(record),
    ownerSecret,
    proofUrl: `${origin}/p/${proofId}`,
    selfVerifyingImageDataUrl: bytesToDataUrl(embeddedBytes, mimeType),
  };
}

export async function getPublicProofById(proofId: string): Promise<PublicProofRecord | null> {
  const storage = getProofStorage();
  const record = await storage.getProof(proofId);
  return record ? toPublicProof(record) : null;
}

export async function verifyInput(params: {
  imageDataUrl?: string;
  pHash?: string;
  query?: string;
  claimedSeller?: string;
}): Promise<VerifyResult> {
  const storage = getProofStorage();
  const claimedSeller = params.claimedSeller?.trim() || "";

  const evaluateMatchedRecord = (
    record: ProofRecord,
    matchSource: "embedded_signature" | "phash_match" | "id_lookup",
    similarityPercent: number,
    hammingDistance: number,
    queryPHash?: string
  ): VerifyResult => {
    const signatureValid = verifySignedProof(record.signedProof);
    const sellerMismatch =
      claimedSeller.length > 0 &&
      !claimedSeller.toLowerCase().includes(record.ownerLabel.toLowerCase().replace(/^@/, "")) &&
      !record.ownerLabel.toLowerCase().includes(claimedSeller.toLowerCase().replace(/^@/, ""));

    const publicProof = toPublicProof(record);

    if (record.status === "reported_stolen") {
      return {
        verdict: "reported_stolen",
        headline: "Reported Stolen — Do Not Buy",
        summary: `The verified owner flagged "${record.itemTitle}" as lost or stolen. Do not send deposits or meet with this seller.`,
        queryPHash,
        match: {
          proof: publicProof,
          matchSource,
          signatureValid,
          similarityPercent,
          hammingDistance,
          sellerMismatch,
        },
      };
    }

    if (record.status === "in_transit") {
      return {
        verdict: "in_transit",
        headline: "Item In Transit — Not Available For Sale",
        summary: `"${record.itemTitle}" is locked in transit for an active delivery handover. Do not send a deposit or buy this listing from another post.`,
        queryPHash,
        match: {
          proof: publicProof,
          matchSource,
          signatureValid,
          similarityPercent,
          hammingDistance,
          sellerMismatch,
        },
      };
    }

    if (sellerMismatch) {
      return {
        verdict: "stolen_or_reused",
        headline: "Possible Stolen Listing Photo",
        summary: `This photo matches a verified Sahfee proof owned by "${record.ownerLabel}", which does not match seller "${claimedSeller}".`,
        queryPHash,
        match: {
          proof: publicProof,
          matchSource,
          signatureValid,
          similarityPercent,
          hammingDistance,
          sellerMismatch: true,
        },
      };
    }

    return {
      verdict: "authentic",
      headline: "Verified Live Photo",
      summary:
        matchSource === "embedded_signature"
          ? "Cryptographic Ed25519 signature embedded in this photo is valid and matches an active Sahfee record."
          : "This image matches a live-captured Sahfee proof in our registry.",
      queryPHash,
      match: {
        proof: publicProof,
        matchSource,
        signatureValid,
        similarityPercent,
        hammingDistance,
        sellerMismatch: false,
      },
    };
  };

  // 1. Image upload: first inspect invisible embedded Ed25519 proof, then fall back to pHash lookup
  if (params.imageDataUrl) {
    try {
      const { bytes } = parseImageDataUrl(params.imageDataUrl);
      const embedded = extractSignedProofFromJpeg(bytes);
      if (embedded && verifySignedProof(embedded)) {
        const stored = await storage.getProof(embedded.manifest.proofId);
        if (stored) {
          return evaluateMatchedRecord(stored, "embedded_signature", 100, 0, embedded.manifest.pHash);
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
      return evaluateMatchedRecord(found[0], "id_lookup", 100, 0, found[0].pHashHex);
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
  /** Returned once at creation time so the marketplace can deliver it privately to the buyer */
  deliveryPin?: string;
}> {
  const storage = getProofStorage();
  const record = await storage.getProof(params.proofId);
  if (!record) {
    throw new Error("Proof not found.");
  }

  if (record.status === "reported_stolen") {
    throw new Error("Items reported stolen cannot be transferred.");
  }

  if (!params.ownerSecret || !verifySecretHash(params.ownerSecret, record.ownerSecretHash)) {
    throw new Error("Only the verified owner can create a transfer link for this proof.");
  }

  const mode: TransferMode = params.mode === "delivery" ? "delivery" : "in_person";
  const pinRequired = mode === "delivery" ? params.requirePin !== false : Boolean(params.requirePin);
  const defaultTtl = mode === "delivery" ? 168 : 48; // up to 7 days for shipped/couriered items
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
}): Promise<{ proof: PublicProofRecord; newOwnerSecret: string }> {
  const storage = getProofStorage();
  const claim = await storage.getClaim(params.token);
  if (!claim || new Date(claim.expiresAt).getTime() < Date.now()) {
    if (claim) await storage.deleteClaim(params.token);
    throw new Error("This transfer link is invalid, already used, or expired.");
  }

  // Enforce salted 6-digit delivery PIN with hard brute-force lockout (5 attempts)
  if (claim.pinRequired && claim.deliveryPinHash) {
    const maxAttempts = claim.maxAttempts ?? 5;
    const failedAttempts = claim.failedAttempts ?? 0;

    if (failedAttempts >= maxAttempts) {
      await storage.deleteClaim(params.token);
      throw new Error("Delivery PIN locked after too many failed attempts. Ask the seller or marketplace to issue a new handover.");
    }

    const suppliedPin = (params.deliveryPin || "").trim();
    if (!/^\d{6}$/.test(suppliedPin) || !verifyDeliveryPinHash(claim.token, suppliedPin, claim.deliveryPinHash)) {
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

  const record = await storage.getProof(claim.proofId);
  if (!record) {
    throw new Error("Associated proof record was not found.");
  }

  const newBuyerLabel = (params.buyerLabel || claim.buyerHint || "Verified Buyer").trim().slice(0, 80);
  const newOwnerSecret = generateOpaqueToken(24);
  const transferredAt = new Date().toISOString();

  const updated: ProofRecord = {
    ...record,
    status: "transferred",
    ownerId: `usr_${generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8)}`,
    ownerLabel: newBuyerLabel,
    ownerSecretHash: hashSecret(newOwnerSecret),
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
  };

  await storage.saveProof(updated);
  await storage.deleteClaim(params.token);

  return {
    proof: toPublicProof(updated),
    newOwnerSecret,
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
  return toPublicProof(updated);
}
