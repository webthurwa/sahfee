/**
 * Storage Adapter Factory
 *
 * Defaults to zero-config `local` storage for frictionless open-source development
 * and single-node Docker deployments. Set `SAHFEE_STORAGE_DRIVER=firebase` to use
 * Cloud Firestore + Cloud Storage on Firebase App Hosting / Cloud Run.
 */

import { FirebaseProofStorageAdapter } from "./firebaseAdapter";
import { LocalProofStorageAdapter } from "./localAdapter";
import { ProofStorageAdapter } from "./types";

declare global {
  var __sahfeeStorageAdapter: ProofStorageAdapter | undefined;
}

function resolveDriverName(): "local" | "firebase" {
  const raw = (process.env.SAHFEE_STORAGE_DRIVER || "local").trim().toLowerCase();
  if (raw === "firebase" || raw === "firestore") {
    return "firebase";
  }
  return "local";
}

export function getProofStorage(): ProofStorageAdapter {
  const desired = resolveDriverName();
  if (global.__sahfeeStorageAdapter && global.__sahfeeStorageAdapter.driverName === desired) {
    return global.__sahfeeStorageAdapter;
  }

  global.__sahfeeStorageAdapter =
    desired === "firebase"
      ? new FirebaseProofStorageAdapter()
      : new LocalProofStorageAdapter();
  return global.__sahfeeStorageAdapter;
}

export type { ProofStorageAdapter, PHashCandidateMatch, StoredImageAsset } from "./types";
