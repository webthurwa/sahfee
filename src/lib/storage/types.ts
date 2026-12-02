/**
 * Pluggable Storage Adapter Interface for Sahfee
 *
 * Allows anyone self-hosting Sahfee to start with zero configuration (local disk adapter)
 * and swap in PostgreSQL, SQLite, or S3/R2 in production without touching core logic.
 */

import { ProofRecord, TransferClaim } from "../proof/types";
import { PHashMatchResult } from "../phash/perceptualHash";

export interface PHashCandidateMatch {
  record: ProofRecord;
  metrics: PHashMatchResult;
}

export interface StoredImageAsset {
  buffer: Buffer;
  mimeType: string;
}

export interface ProofStorageAdapter {
  readonly driverName: string;

  saveImage(proofId: string, buffer: Buffer, mimeType: string): Promise<string>;
  getImage(proofId: string): Promise<StoredImageAsset | null>;
  deleteImage(proofId: string): Promise<void>;

  saveProof(record: ProofRecord): Promise<void>;
  getProof(proofId: string): Promise<ProofRecord | null>;
  listProofs(limit?: number): Promise<ProofRecord[]>;
  deleteProof(proofId: string): Promise<boolean>;

  findByPHash(pHashBinary: string, maxHammingDistance?: number): Promise<PHashCandidateMatch[]>;
  searchByText(query: string): Promise<ProofRecord[]>;

  saveClaim(claim: TransferClaim): Promise<void>;
  getClaim(token: string): Promise<TransferClaim | null>;
  deleteClaim(token: string): Promise<void>;
}
