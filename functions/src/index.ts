/**
 * Sahfee Firebase Cloud Functions v2
 *
 * Ensures that whenever a proof document is deleted from Cloud Firestore — whether
 * via the Sahfee REST API, the Firebase Console, an Admin script, or Firestore TTL —
 * its hosted image binaries in Cloud Storage (`sahfee-images/{proofId}.{jpg,png,webp}`),
 * Firestore fallback image doc (`{prefix}_proof_images/{proofId}`), and any orphaned
 * linked records (claims, challenges, agent invites, child proofs) are cleanly removed.
 */

import { getApps, initializeApp } from "firebase-admin/app";
import { DocumentReference, Firestore, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import * as logger from "firebase-functions/logger";
import { onDocumentDeleted } from "firebase-functions/v2/firestore";

const IMAGE_EXTENSIONS = [".jpg", ".png", ".webp"] as const;
const MAX_BATCH_DELETE_SIZE = 400;
const MAX_RETRY_EVENT_AGE_MS = 60 * 60 * 1000; // 1 hour

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

function getCollectionPrefix(): string {
  const raw = (process.env.SAHFEE_FIRESTORE_PREFIX || "sahfee").trim();
  return raw.replace(/[^a-zA-Z0-9_-]/g, "") || "sahfee";
}

function getDatabaseId(): string | undefined {
  const raw = process.env.SAHFEE_FIRESTORE_DATABASE_ID?.trim();
  return raw && raw !== "(default)" ? raw : undefined;
}

function parseFirebaseConfig(): { projectId?: string; storageBucket?: string } {
  const raw = process.env.FIREBASE_CONFIG;
  if (!raw || !raw.trim().startsWith("{")) return {};
  try {
    const parsed = JSON.parse(raw) as { projectId?: unknown; storageBucket?: unknown };
    return {
      projectId: typeof parsed.projectId === "string" ? parsed.projectId : undefined,
      storageBucket: typeof parsed.storageBucket === "string" ? parsed.storageBucket : undefined,
    };
  } catch {
    return {};
  }
}

function resolveStorageBucketName(): string | undefined {
  const explicit =
    process.env.SAHFEE_FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim();
  if (explicit) return explicit;

  const fromConfig = parseFirebaseConfig();
  if (fromConfig.storageBucket) return fromConfig.storageBucket;

  const projectId =
    fromConfig.projectId ||
    process.env.GCLOUD_PROJECT?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim();
  if (projectId) return `${projectId}.firebasestorage.app`;

  return undefined;
}

function isNotFoundOrMissingBucketError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (code === 404 || code === "404" || code === "ENOENT") {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes("No such object") ||
    message.includes("The specified bucket does not exist")
  );
}

function ensureAdminApp() {
  if (getApps().length === 0) {
    const bucketName = resolveStorageBucketName();
    initializeApp(bucketName ? { storageBucket: bucketName } : undefined);
  }
  return getApps()[0];
}

function getDb(): Firestore {
  const app = ensureAdminApp();
  const databaseId = getDatabaseId();
  return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
}

async function batchDeleteRefs(db: Firestore, refs: DocumentReference[]): Promise<number> {
  if (refs.length === 0) return 0;
  let deleted = 0;
  for (let i = 0; i < refs.length; i += MAX_BATCH_DELETE_SIZE) {
    const chunk = refs.slice(i, i + MAX_BATCH_DELETE_SIZE);
    const batch = db.batch();
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

const collectionPrefix = getCollectionPrefix();
const databaseId = getDatabaseId();
const functionsRegion = process.env.SAHFEE_FUNCTIONS_REGION?.trim() || undefined;

/**
 * Triggered whenever a document in `{prefix}_proofs/{proofId}` is deleted.
 * Idempotent: safe whether the deletion originated from Sahfee's API cascade
 * or directly from the Firebase Console / Admin SDK / TTL policy.
 */
export const onProofDeleted = onDocumentDeleted(
  {
    document: `${collectionPrefix}_proofs/{proofId}`,
    retry: true,
    ...(databaseId ? { database: databaseId } : {}),
    ...(functionsRegion ? { region: functionsRegion } : {}),
  },
  async (event) => {
    const rawProofId = event.params.proofId;
    const safeId = sanitizeId(rawProofId);
    if (!safeId) {
      logger.warn("Skipping cleanup for invalid proofId", { rawProofId });
      return;
    }

    // Guard against unbounded retries on permanently misconfigured environments
    const eventTimestampMs = event.time ? Date.parse(event.time) : NaN;
    if (!Number.isNaN(eventTimestampMs) && Date.now() - eventTimestampMs > MAX_RETRY_EVENT_AGE_MS) {
      logger.warn("Dropping stale proof deletion retry event", {
        proofId: safeId,
        eventTime: event.time,
      });
      return;
    }

    const app = ensureAdminApp();
    const db = getDb();
    const bucketName = resolveStorageBucketName();
    const storageErrors: string[] = [];

    // 1. Delete hosted image binaries from Cloud Storage (`sahfee-images/{proofId}.{ext}`)
    if (bucketName) {
      const bucket = getStorage(app).bucket(bucketName);
      await Promise.all(
        IMAGE_EXTENSIONS.map(async (ext) => {
          const objectPath = `sahfee-images/${safeId}${ext}`;
          try {
            await bucket.file(objectPath).delete({ ignoreNotFound: true });
          } catch (err) {
            if (isNotFoundOrMissingBucketError(err)) {
              return;
            }
            const msg = err instanceof Error ? err.message : String(err);
            logger.error("Failed to delete proof image from Cloud Storage", {
              proofId: safeId,
              bucketName,
              objectPath,
              error: msg,
            });
            storageErrors.push(`${objectPath}: ${msg}`);
          }
        })
      );
    }

    // 2. Delete Firestore fallback image document (if image was stored in fallback collection)
    await db.collection(`${collectionPrefix}_proof_images`).doc(safeId).delete();

    // 3. Cascade-delete any orphaned related records (no-op if already removed via API cascade)
    const [claimsSnap, challengesSnap, agentInvitesSnap, anchorChildrenSnap, parentChildrenSnap] =
      await Promise.all([
        db.collection(`${collectionPrefix}_claims`).where("proofId", "==", rawProofId).get(),
        db
          .collection(`${collectionPrefix}_challenges`)
          .where("targetProofId", "==", rawProofId)
          .get(),
        db
          .collection(`${collectionPrefix}_agent_invites`)
          .where("proofId", "==", rawProofId)
          .get(),
        db
          .collection(`${collectionPrefix}_proofs`)
          .where("anchorProofId", "==", rawProofId)
          .get(),
        db
          .collection(`${collectionPrefix}_proofs`)
          .where("parentProofId", "==", rawProofId)
          .get(),
      ]);

    const childProofRefs = new Map<string, DocumentReference>();
    for (const doc of [...anchorChildrenSnap.docs, ...parentChildrenSnap.docs]) {
      if (doc.id !== rawProofId) {
        childProofRefs.set(doc.id, doc.ref);
      }
    }

    const [deletedClaims, deletedChallenges, deletedAgentInvites, deletedChildProofs] =
      await Promise.all([
        batchDeleteRefs(
          db,
          claimsSnap.docs.map((d) => d.ref)
        ),
        batchDeleteRefs(
          db,
          challengesSnap.docs.map((d) => d.ref)
        ),
        batchDeleteRefs(
          db,
          agentInvitesSnap.docs.map((d) => d.ref)
        ),
        // Deleting child proof docs fires onProofDeleted for each child, cleaning their images too.
        batchDeleteRefs(db, Array.from(childProofRefs.values())),
      ]);

    logger.info("Completed cascading cleanup for deleted proof", {
      proofId: safeId,
      bucketName: bucketName ?? null,
      deletedClaims,
      deletedChallenges,
      deletedAgentInvites,
      deletedChildProofs,
      storageErrorCount: storageErrors.length,
    });

    if (storageErrors.length > 0) {
      throw new Error(
        `Transient Cloud Storage cleanup failure for proof ${safeId}: ${storageErrors.join("; ")}`
      );
    }
  }
);
