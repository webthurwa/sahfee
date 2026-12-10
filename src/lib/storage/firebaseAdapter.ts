/**
 * Firebase (Cloud Firestore + Cloud Storage) Storage Adapter for Sahfee
 *
 * Production-grade persistent storage adapter for Firebase App Hosting, Cloud Run,
 * or any Node.js host backed by Google Cloud / Firebase.
 *
 * Zero hardcoded credentials:
 * - On Firebase App Hosting & Cloud Run, authenticates automatically via Application
 *   Default Credentials (ADC) and resolves the default bucket from `FIREBASE_CONFIG`.
 * - Elsewhere, honors `GOOGLE_APPLICATION_CREDENTIALS` or `FIREBASE_SERVICE_ACCOUNT_JSON`
 *   plus `SAHFEE_FIREBASE_STORAGE_BUCKET`.
 *
 * Storage layout:
 * - Firestore `{prefix}_proofs/{proofId}`: ProofRecord + indexed `pHashChunks` (4x16-bit Pigeonhole)
 * - Firestore `{prefix}_claims/{token}`: TransferClaim
 * - Cloud Storage `sahfee-images/{proofId}.{ext}`: Self-verifying binary images (up to 8 MB)
 *   (Gracefully falls back to `{prefix}_proof_images/{proofId}` for images <= 700 KB if
 *   Firebase Storage has not been initialized yet.)
 */

import { App, cert, getApps, initializeApp } from "firebase-admin/app";
import { Firestore, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { comparePHashes } from "../phash/perceptualHash";
import {
  AgentInvite,
  CaptureSession,
  EncryptedVaultRecord,
  LiveChallenge,
  ProofRecord,
  TransferClaim,
} from "../proof/types";
import { PHashCandidateMatch, ProofStorageAdapter, StoredImageAsset } from "./types";

const MAX_FIRESTORE_FALLBACK_IMAGE_BYTES = 700 * 1024;
const FUZZY_PHASH_SCAN_LIMIT = 2000;
const TEXT_SEARCH_SCAN_LIMIT = 200;

interface FirebaseRuntimeState {
  app: App;
  db: Firestore;
  bucketName?: string;
}

interface StoredProofDocument extends ProofRecord {
  pHashChunks?: string[];
}

interface FallbackImageDocument {
  proofId: string;
  mimeType: string;
  bytes: Buffer | Uint8Array;
  updatedAt: string;
}

declare global {
  var __sahfeeFirebaseState: FirebaseRuntimeState | undefined;
  var __sahfeeStorageFallbackWarned: boolean | undefined;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes("png")) return "png";
  if (mimeType.includes("webp")) return "webp";
  return "jpg";
}

function mimeForExtension(ext: string): string {
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

function getCollectionPrefix(): string {
  const raw = (process.env.SAHFEE_FIRESTORE_PREFIX || "sahfee").trim();
  return raw.replace(/[^a-zA-Z0-9_-]/g, "") || "sahfee";
}

function parseFirebaseConfigEnv(): { projectId?: string; storageBucket?: string } {
  for (const raw of [process.env.FIREBASE_CONFIG, process.env.FIREBASE_WEBAPP_CONFIG]) {
    if (!raw || !raw.trim().startsWith("{")) continue;
    try {
      const parsed = JSON.parse(raw) as { projectId?: string; storageBucket?: string };
      if (parsed.projectId || parsed.storageBucket) {
        return {
          projectId: typeof parsed.projectId === "string" ? parsed.projectId : undefined,
          storageBucket: typeof parsed.storageBucket === "string" ? parsed.storageBucket : undefined,
        };
      }
    } catch {
      // Ignore malformed JSON env var and try next source
    }
  }
  return {};
}

function resolveStorageBucketName(): string | undefined {
  const explicit =
    process.env.SAHFEE_FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim();
  if (explicit) return explicit;

  const fromConfig = parseFirebaseConfigEnv();
  if (fromConfig.storageBucket) return fromConfig.storageBucket;

  const projectId =
    fromConfig.projectId ||
    process.env.GCLOUD_PROJECT?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim();
  if (projectId) return `${projectId}.firebasestorage.app`;

  return undefined;
}

function parseServiceAccountEnv(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const decoded = Buffer.from(trimmed, "base64").toString("utf-8");
  return JSON.parse(decoded) as Record<string, unknown>;
}

function getFirebaseState(): FirebaseRuntimeState {
  if (global.__sahfeeFirebaseState) {
    return global.__sahfeeFirebaseState;
  }

  const bucketName = resolveStorageBucketName();
  const existingApps = getApps();
  let app: App;

  if (existingApps.length > 0) {
    app = existingApps[0];
  } else {
    const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (serviceAccountRaw) {
      const parsed = parseServiceAccountEnv(serviceAccountRaw);
      app = initializeApp({
        credential: cert(parsed as Parameters<typeof cert>[0]),
        ...(bucketName ? { storageBucket: bucketName } : {}),
      });
    } else {
      app = initializeApp(bucketName ? { storageBucket: bucketName } : undefined);
    }
  }

  const databaseId = process.env.SAHFEE_FIRESTORE_DATABASE_ID?.trim();
  const db = databaseId && databaseId !== "(default)" ? getFirestore(app, databaseId) : getFirestore(app);

  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Firestore instance already initialized in this process
  }

  const state: FirebaseRuntimeState = { app, db, bucketName };
  global.__sahfeeFirebaseState = state;
  return state;
}

function computePHashChunks(pHashBinary: string): string[] {
  if (!pHashBinary || pHashBinary.length < 64) return [];
  return [
    `0:${pHashBinary.slice(0, 16)}`,
    `1:${pHashBinary.slice(16, 32)}`,
    `2:${pHashBinary.slice(32, 48)}`,
    `3:${pHashBinary.slice(48, 64)}`,
  ];
}

function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefined(val);
      }
    }
    return out as T;
  }
  return value;
}

function toProofRecord(doc: StoredProofDocument): ProofRecord {
  const { pHashChunks: _chunks, ...record } = doc;
  void _chunks;
  return record;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  return code === 404 || code === "404" || code === "ENOENT";
}

export class FirebaseProofStorageAdapter implements ProofStorageAdapter {
  readonly driverName = "firebase";

  private get proofsCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_proofs`);
  }

  private get claimsCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_claims`);
  }

  private get fallbackImagesCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_proof_images`);
  }

  private get vaultsCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_vaults`);
  }

  private get challengesCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_challenges`);
  }

  private get agentInvitesCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_agent_invites`);
  }

  private get captureSessionsCollection() {
    const { db } = getFirebaseState();
    return db.collection(`${getCollectionPrefix()}_capture_sessions`);
  }

  private getStorageBucket() {
    const { app, bucketName } = getFirebaseState();
    if (!bucketName) return null;
    return getStorage(app).bucket(bucketName);
  }

  async saveImage(proofId: string, buffer: Buffer, mimeType: string): Promise<string> {
    const safeId = sanitizeId(proofId);
    const ext = extensionForMime(mimeType);
    const bucket = this.getStorageBucket();

    if (bucket) {
      try {
        const file = bucket.file(`sahfee-images/${safeId}.${ext}`);
        await file.save(buffer, {
          contentType: mimeType,
          resumable: false,
          metadata: {
            cacheControl: "public, max-age=300, must-revalidate",
          },
        });
        return `/api/v1/proofs/${safeId}/image`;
      } catch (err) {
        if (buffer.byteLength > MAX_FIRESTORE_FALLBACK_IMAGE_BYTES) {
          const reason = err instanceof Error ? err.message : String(err);
          throw new Error(
            `Cloud Storage upload failed for image > 700 KB (${reason}). Ensure Firebase Storage is enabled and SAHFEE_FIREBASE_STORAGE_BUCKET is configured.`
          );
        }
        if (!global.__sahfeeStorageFallbackWarned) {
          global.__sahfeeStorageFallbackWarned = true;
          console.warn(
            "Cloud Storage bucket unavailable; falling back to Firestore blob storage for images <= 700 KB:",
            err instanceof Error ? err.message : err
          );
        }
      }
    }

    if (buffer.byteLength > MAX_FIRESTORE_FALLBACK_IMAGE_BYTES) {
      throw new Error(
        "Image exceeds 700 KB fallback limit and no Firebase Storage bucket is configured. Set SAHFEE_FIREBASE_STORAGE_BUCKET."
      );
    }

    const payload: FallbackImageDocument = {
      proofId: safeId,
      mimeType,
      bytes: buffer,
      updatedAt: new Date().toISOString(),
    };
    await this.fallbackImagesCollection.doc(safeId).set(payload);
    return `/api/v1/proofs/${safeId}/image`;
  }

  async getImage(proofId: string): Promise<StoredImageAsset | null> {
    const safeId = sanitizeId(proofId);
    const bucket = this.getStorageBucket();

    if (bucket) {
      for (const ext of [".jpg", ".png", ".webp"]) {
        try {
          const [buffer] = await bucket.file(`sahfee-images/${safeId}${ext}`).download();
          return {
            buffer,
            mimeType: mimeForExtension(ext),
          };
        } catch (err) {
          if (isNotFoundError(err)) {
            continue;
          }
          // Bucket missing or inaccessible; check Firestore fallback below
          break;
        }
      }
    }

    const snap = await this.fallbackImagesCollection.doc(safeId).get();
    if (!snap.exists) return null;

    const data = snap.data() as FallbackImageDocument | undefined;
    if (!data?.bytes) return null;

    return {
      buffer: Buffer.isBuffer(data.bytes) ? data.bytes : Buffer.from(data.bytes),
      mimeType: data.mimeType || "image/jpeg",
    };
  }

  async deleteImage(proofId: string): Promise<void> {
    const safeId = sanitizeId(proofId);
    const bucket = this.getStorageBucket();

    if (bucket) {
      await Promise.all(
        [".jpg", ".png", ".webp"].map(async (ext) => {
          const objectPath = `sahfee-images/${safeId}${ext}`;
          try {
            await bucket.file(objectPath).delete({ ignoreNotFound: true });
          } catch (err) {
            if (!isNotFoundError(err)) {
              console.error(
                `[sahfee:firebase] Failed to delete Cloud Storage object ${objectPath}:`,
                err instanceof Error ? err.message : err
              );
            }
          }
        })
      );
    }

    try {
      await this.fallbackImagesCollection.doc(safeId).delete();
    } catch (err) {
      if (!isNotFoundError(err)) {
        console.error(
          `[sahfee:firebase] Failed to delete fallback image doc ${safeId}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  }

  async saveProof(record: ProofRecord): Promise<void> {
    const docData: StoredProofDocument = stripUndefined({
      ...record,
      pHashChunks: computePHashChunks(record.pHashBinary),
    });
    await this.proofsCollection.doc(record.proofId).set(docData);
  }

  async getProof(proofId: string): Promise<ProofRecord | null> {
    const snap = await this.proofsCollection.doc(proofId).get();
    if (!snap.exists) return null;
    const data = snap.data() as StoredProofDocument | undefined;
    return data ? toProofRecord(data) : null;
  }

  async listProofs(limit: number = 50): Promise<ProofRecord[]> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const snap = await this.proofsCollection
      .orderBy("capturedAt", "desc")
      .limit(safeLimit)
      .get();

    return snap.docs.map((doc) => toProofRecord(doc.data() as StoredProofDocument));
  }

  async deleteProof(proofId: string): Promise<boolean> {
    const ref = this.proofsCollection.doc(proofId);
    const snap = await ref.get();
    if (!snap.exists) return false;
    // Clean up hosted image bytes before removing the Firestore record so transient
    // crashes do not silently orphan binaries (the onDocumentDeleted Cloud Function
    // also acts as an idempotent backup safety net).
    await this.deleteImage(proofId);
    await ref.delete();
    return true;
  }

  async findByPHash(
    pHashBinary: string,
    maxHammingDistance: number = 14
  ): Promise<PHashCandidateMatch[]> {
    const matchesById = new Map<string, PHashCandidateMatch>();
    const chunks = computePHashChunks(pHashBinary);

    // 1. Fast indexed Pigeonhole lookup (guaranteed to catch all matches with distance <= 3)
    if (chunks.length > 0) {
      const chunkSnap = await this.proofsCollection
        .where("pHashChunks", "array-contains-any", chunks)
        .get();

      for (const doc of chunkSnap.docs) {
        const record = toProofRecord(doc.data() as StoredProofDocument);
        const metrics = comparePHashes(pHashBinary, record.pHashBinary);
        if (metrics.distance <= maxHammingDistance) {
          matchesById.set(record.proofId, { record, metrics });
        }
      }
    }

    const hasStrongMatch = Array.from(matchesById.values()).some((m) => m.metrics.distance <= 3);

    // 2. Fuzzy scan fallback for heavily compressed/cropped screenshots (distance 4..maxHammingDistance)
    if (maxHammingDistance >= 4 && !hasStrongMatch) {
      const { db } = getFirebaseState();
      const scanSnap = await this.proofsCollection
        .orderBy("capturedAt", "desc")
        .select("proofId", "pHashBinary")
        .limit(FUZZY_PHASH_SCAN_LIMIT)
        .get();

      const fuzzyHits: Array<{ proofId: string; metrics: ReturnType<typeof comparePHashes> }> = [];
      for (const doc of scanSnap.docs) {
        if (matchesById.has(doc.id)) continue;
        const hashBin = doc.get("pHashBinary") as string | undefined;
        if (!hashBin) continue;
        const metrics = comparePHashes(pHashBinary, hashBin);
        if (metrics.distance <= maxHammingDistance) {
          fuzzyHits.push({ proofId: doc.id, metrics });
        }
      }

      if (fuzzyHits.length > 0) {
        fuzzyHits.sort((a, b) => a.metrics.distance - b.metrics.distance);
        const topHits = fuzzyHits.slice(0, 10);
        const refs = topHits.map((hit) => this.proofsCollection.doc(hit.proofId));
        const fullDocs = await db.getAll(...refs);

        for (let i = 0; i < fullDocs.length; i++) {
          const snap = fullDocs[i];
          if (!snap.exists) continue;
          const record = toProofRecord(snap.data() as StoredProofDocument);
          matchesById.set(record.proofId, { record, metrics: topHits[i].metrics });
        }
      }
    }

    return Array.from(matchesById.values()).sort(
      (a, b) => a.metrics.distance - b.metrics.distance
    );
  }

  async searchByText(query: string): Promise<ProofRecord[]> {
    const clean = query.trim().toLowerCase();
    if (!clean) return [];

    // Direct ID or /p/[id] URL lookup first
    const urlIdMatch = clean.match(/\/p\/([a-z0-9_-]+)/i);
    const extractedId = urlIdMatch ? urlIdMatch[1] : clean;

    const exact = await this.getProof(extractedId);
    if (exact) return [exact];

    const recent = await this.listProofs(TEXT_SEARCH_SCAN_LIMIT);
    return recent.filter(
      (record) =>
        record.proofId.toLowerCase() === extractedId ||
        record.itemTitle.toLowerCase().includes(clean) ||
        record.ownerLabel.toLowerCase().includes(clean)
    );
  }

  async saveClaim(claim: TransferClaim): Promise<void> {
    await this.claimsCollection.doc(claim.token).set(stripUndefined(claim));
  }

  async getClaim(token: string): Promise<TransferClaim | null> {
    const snap = await this.claimsCollection.doc(token).get();
    if (!snap.exists) return null;
    return (snap.data() as TransferClaim) || null;
  }

  async deleteClaim(token: string): Promise<void> {
    await this.claimsCollection.doc(token).delete();
  }

  async deleteClaimsByProofId(proofId: string): Promise<number> {
    const snap = await this.claimsCollection.where("proofId", "==", proofId).get();
    if (snap.empty) return 0;
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
    return snap.size;
  }

  async findChildProofs(masterProofId: string): Promise<ProofRecord[]> {
    const [byAnchor, byParent] = await Promise.all([
      this.proofsCollection.where("anchorProofId", "==", masterProofId).get(),
      this.proofsCollection.where("parentProofId", "==", masterProofId).get(),
    ]);
    const map = new Map<string, ProofRecord>();
    for (const doc of [...byAnchor.docs, ...byParent.docs]) {
      const rec = toProofRecord(doc.data() as StoredProofDocument);
      map.set(rec.proofId, rec);
    }
    return Array.from(map.values());
  }

  async saveVault(vault: EncryptedVaultRecord): Promise<void> {
    await this.vaultsCollection.doc(vault.vaultId).set(stripUndefined(vault));
  }

  async getVault(vaultId: string): Promise<EncryptedVaultRecord | null> {
    const snap = await this.vaultsCollection.doc(vaultId).get();
    if (!snap.exists) return null;
    return (snap.data() as EncryptedVaultRecord) || null;
  }

  async deleteVault(vaultId: string): Promise<boolean> {
    const ref = this.vaultsCollection.doc(vaultId);
    const snap = await ref.get();
    if (!snap.exists) return false;
    await ref.delete();
    return true;
  }

  async saveChallenge(challenge: LiveChallenge): Promise<void> {
    await this.challengesCollection.doc(challenge.challengeId).set(stripUndefined(challenge));
  }

  async getChallenge(challengeId: string): Promise<LiveChallenge | null> {
    const snap = await this.challengesCollection.doc(challengeId).get();
    if (!snap.exists) return null;
    return (snap.data() as LiveChallenge) || null;
  }

  async deleteChallenge(challengeId: string): Promise<void> {
    await this.challengesCollection.doc(challengeId).delete();
  }

  async deleteChallengesByProofId(proofId: string): Promise<number> {
    const snap = await this.challengesCollection.where("targetProofId", "==", proofId).get();
    if (snap.empty) return 0;
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
    return snap.size;
  }

  async saveAgentInvite(invite: AgentInvite): Promise<void> {
    await this.agentInvitesCollection.doc(invite.token).set(stripUndefined(invite));
  }

  async getAgentInvite(token: string): Promise<AgentInvite | null> {
    const snap = await this.agentInvitesCollection.doc(token).get();
    if (!snap.exists) return null;
    return (snap.data() as AgentInvite) || null;
  }

  async deleteAgentInvite(token: string): Promise<void> {
    await this.agentInvitesCollection.doc(token).delete();
  }

  async deleteAgentInvitesByProofId(proofId: string): Promise<number> {
    const snap = await this.agentInvitesCollection.where("proofId", "==", proofId).get();
    if (snap.empty) return 0;
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
    return snap.size;
  }

  async deleteAgentInvitesByAgentId(proofId: string, agentId: string): Promise<number> {
    const snap = await this.agentInvitesCollection
      .where("proofId", "==", proofId)
      .where("agentId", "==", agentId)
      .get();
    if (snap.empty) return 0;
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
    return snap.size;
  }

  async saveCaptureSession(session: CaptureSession): Promise<void> {
    await this.captureSessionsCollection.doc(session.sessionId).set(stripUndefined(session));
  }

  async getCaptureSession(sessionId: string): Promise<CaptureSession | null> {
    const snap = await this.captureSessionsCollection.doc(sessionId).get();
    if (!snap.exists) return null;
    return (snap.data() as CaptureSession) || null;
  }

  async deleteCaptureSession(sessionId: string): Promise<void> {
    await this.captureSessionsCollection.doc(sessionId).delete();
  }
}
