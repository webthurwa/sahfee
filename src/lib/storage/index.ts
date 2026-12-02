/**
 * Storage Adapter Factory
 *
 * Defaults to zero-config `local` storage for frictionless open-source development
 * and single-node Docker deployments. Community/production adapters (PostgreSQL,
 * SQLite, S3/R2) can be registered here behind `ProofStorageAdapter`.
 */

import { LocalProofStorageAdapter } from "./localAdapter";
import { ProofStorageAdapter } from "./types";

declare global {
  var __sahfeeStorageAdapter: ProofStorageAdapter | undefined;
}

export function getProofStorage(): ProofStorageAdapter {
  if (global.__sahfeeStorageAdapter) {
    return global.__sahfeeStorageAdapter;
  }

  global.__sahfeeStorageAdapter = new LocalProofStorageAdapter();
  return global.__sahfeeStorageAdapter;
}

export type { ProofStorageAdapter, PHashCandidateMatch, StoredImageAsset } from "./types";
