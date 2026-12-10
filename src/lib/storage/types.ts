/**
 * Pluggable Storage Adapter Interface for Sahfee
 *
 * Allows anyone self-hosting Sahfee to start with zero configuration (local disk adapter)
 * and swap in Firebase/Firestore, PostgreSQL, SQLite, or S3/R2 in production without touching core logic.
 */

import {
  AgentInvite,
  CaptureSession,
  EncryptedVaultRecord,
  LiveChallenge,
  ProofRecord,
  TransferClaim,
} from "../proof/types";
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
  findChildProofs(masterProofId: string): Promise<ProofRecord[]>;

  saveClaim(claim: TransferClaim): Promise<void>;
  getClaim(token: string): Promise<TransferClaim | null>;
  deleteClaim(token: string): Promise<void>;
  deleteClaimsByProofId(proofId: string): Promise<number>;

  // Pillar 3: Zero-Knowledge Encrypted Passkey / Recovery Vaults
  saveVault(vault: EncryptedVaultRecord): Promise<void>;
  getVault(vaultId: string): Promise<EncryptedVaultRecord | null>;
  deleteVault(vaultId: string): Promise<boolean>;

  // Pillar 4: Automated Live Challenge Disputes
  saveChallenge(challenge: LiveChallenge): Promise<void>;
  getChallenge(challengeId: string): Promise<LiveChallenge | null>;
  deleteChallenge(challengeId: string): Promise<void>;
  deleteChallengesByProofId(proofId: string): Promise<number>;

  // Pillar 5: Authorized Agent Delegation Invites
  saveAgentInvite(invite: AgentInvite): Promise<void>;
  getAgentInvite(token: string): Promise<AgentInvite | null>;
  deleteAgentInvite(token: string): Promise<void>;
  deleteAgentInvitesByProofId(proofId: string): Promise<number>;
  deleteAgentInvitesByAgentId(proofId: string, agentId: string): Promise<number>;

  // Cross-Device Desktop-to-Mobile QR Handoff Capture Sessions
  saveCaptureSession(session: CaptureSession): Promise<void>;
  getCaptureSession(sessionId: string): Promise<CaptureSession | null>;
  deleteCaptureSession(sessionId: string): Promise<void>;
}
