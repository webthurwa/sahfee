/**
 * Zero-Config Local File + In-Memory Pigeonhole pHash Storage Adapter
 *
 * Default storage driver for open-source local development and single-node Docker deployments.
 * - Persists proof metadata & claims to `.sahfee-data/store.json` (atomic writes)
 * - Persists raw binary images to `.sahfee-data/images/{proofId}.{ext}` (never base64 in JSON)
 * - Maintains an in-memory 4x16-bit Pigeonhole chunk index for sub-millisecond pHash lookups
 */

import fs from "node:fs";
import path from "node:path";
import {
  AgentInvite,
  CaptureSession,
  EncryptedVaultRecord,
  LiveChallenge,
  ProofRecord,
  TransferClaim,
} from "../proof/types";
import { comparePHashes } from "../phash/perceptualHash";
import { PHashCandidateMatch, ProofStorageAdapter, StoredImageAsset } from "./types";

interface PersistedStoreFile {
  version: 1;
  proofs: Record<string, ProofRecord>;
  claims: Record<string, TransferClaim>;
  vaults?: Record<string, EncryptedVaultRecord>;
  challenges?: Record<string, LiveChallenge>;
  agentInvites?: Record<string, AgentInvite>;
  captureSessions?: Record<string, CaptureSession>;
}

interface LocalMemoryState {
  initialized: boolean;
  dataDir: string;
  proofs: Map<string, ProofRecord>;
  claims: Map<string, TransferClaim>;
  vaults: Map<string, EncryptedVaultRecord>;
  challenges: Map<string, LiveChallenge>;
  agentInvites: Map<string, AgentInvite>;
  captureSessions: Map<string, CaptureSession>;
  chunkIndexes: Map<number, Map<string, Set<string>>>;
}

declare global {
  var __sahfeeLocalStore: LocalMemoryState | undefined;
}

function getDataDir(): string {
  return process.env.SAHFEE_DATA_DIR || path.join(process.cwd(), ".sahfee-data");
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

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

function createEmptyChunkIndexes(): Map<number, Map<string, Set<string>>> {
  const map = new Map<number, Map<string, Set<string>>>();
  for (let i = 0; i < 4; i++) {
    map.set(i, new Map());
  }
  return map;
}

function indexProofChunks(
  chunkIndexes: Map<number, Map<string, Set<string>>>,
  record: ProofRecord
) {
  const bin = record.pHashBinary;
  if (!bin || bin.length < 64) return;
  for (let i = 0; i < 4; i++) {
    const chunk = bin.slice(i * 16, (i + 1) * 16);
    const table = chunkIndexes.get(i)!;
    let bucket = table.get(chunk);
    if (!bucket) {
      bucket = new Set();
      table.set(chunk, bucket);
    }
    bucket.add(record.proofId);
  }
}

function unindexProofChunks(
  chunkIndexes: Map<number, Map<string, Set<string>>>,
  record: ProofRecord
) {
  const bin = record.pHashBinary;
  if (!bin || bin.length < 64) return;
  for (let i = 0; i < 4; i++) {
    const chunk = bin.slice(i * 16, (i + 1) * 16);
    const bucket = chunkIndexes.get(i)?.get(chunk);
    bucket?.delete(record.proofId);
  }
}

function getState(): LocalMemoryState {
  const dataDir = getDataDir();
  if (global.__sahfeeLocalStore && global.__sahfeeLocalStore.dataDir === dataDir) {
    return global.__sahfeeLocalStore;
  }

  const state: LocalMemoryState = {
    initialized: true,
    dataDir,
    proofs: new Map(),
    claims: new Map(),
    vaults: new Map(),
    challenges: new Map(),
    agentInvites: new Map(),
    captureSessions: new Map(),
    chunkIndexes: createEmptyChunkIndexes(),
  };

  const storePath = path.join(dataDir, "store.json");
  try {
    if (fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, "utf-8")) as PersistedStoreFile;
      for (const record of Object.values(parsed.proofs || {})) {
        state.proofs.set(record.proofId, record);
        indexProofChunks(state.chunkIndexes, record);
      }
      for (const claim of Object.values(parsed.claims || {})) {
        state.claims.set(claim.token, claim);
      }
      for (const vault of Object.values(parsed.vaults || {})) {
        state.vaults.set(vault.vaultId, vault);
      }
      for (const challenge of Object.values(parsed.challenges || {})) {
        state.challenges.set(challenge.challengeId, challenge);
      }
      for (const invite of Object.values(parsed.agentInvites || {})) {
        state.agentInvites.set(invite.token, invite);
      }
      for (const session of Object.values(parsed.captureSessions || {})) {
        state.captureSessions.set(session.sessionId, session);
      }
    }
  } catch (err) {
    console.warn("Could not hydrate local store from disk:", err);
  }

  global.__sahfeeLocalStore = state;
  return state;
}

function persistState(state: LocalMemoryState): void {
  const storePath = path.join(state.dataDir, "store.json");
  const tempPath = `${storePath}.tmp`;
  try {
    fs.mkdirSync(state.dataDir, { recursive: true });
    const payload: PersistedStoreFile = {
      version: 1,
      proofs: Object.fromEntries(state.proofs.entries()),
      claims: Object.fromEntries(state.claims.entries()),
      vaults: Object.fromEntries(state.vaults.entries()),
      challenges: Object.fromEntries(state.challenges.entries()),
      agentInvites: Object.fromEntries(state.agentInvites.entries()),
      captureSessions: Object.fromEntries(state.captureSessions.entries()),
    };
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), "utf-8");
    fs.renameSync(tempPath, storePath);
  } catch (err) {
    console.warn("Could not persist local store to disk (running in-memory):", err);
  }
}

export class LocalProofStorageAdapter implements ProofStorageAdapter {
  readonly driverName = "local";

  async saveImage(proofId: string, buffer: Buffer, mimeType: string): Promise<string> {
    const state = getState();
    const safeId = sanitizeId(proofId);
    const ext = extensionForMime(mimeType);
    const imagesDir = path.join(state.dataDir, "images");
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.writeFileSync(path.join(imagesDir, `${safeId}.${ext}`), buffer);
    return `/api/v1/proofs/${safeId}/image`;
  }

  async getImage(proofId: string): Promise<StoredImageAsset | null> {
    const state = getState();
    const safeId = sanitizeId(proofId);
    const imagesDir = path.join(state.dataDir, "images");

    for (const ext of [".jpg", ".png", ".webp"]) {
      const candidate = path.join(imagesDir, `${safeId}${ext}`);
      if (fs.existsSync(candidate)) {
        return {
          buffer: fs.readFileSync(candidate),
          mimeType: mimeForExtension(ext),
        };
      }
    }
    return null;
  }

  async deleteImage(proofId: string): Promise<void> {
    const state = getState();
    const safeId = sanitizeId(proofId);
    const imagesDir = path.join(state.dataDir, "images");
    for (const ext of [".jpg", ".png", ".webp"]) {
      const candidate = path.join(imagesDir, `${safeId}${ext}`);
      if (fs.existsSync(candidate)) {
        fs.unlinkSync(candidate);
      }
    }
  }

  async saveProof(record: ProofRecord): Promise<void> {
    const state = getState();
    const existing = state.proofs.get(record.proofId);
    if (existing) {
      unindexProofChunks(state.chunkIndexes, existing);
    }
    state.proofs.set(record.proofId, record);
    indexProofChunks(state.chunkIndexes, record);
    persistState(state);
  }

  async getProof(proofId: string): Promise<ProofRecord | null> {
    const state = getState();
    return state.proofs.get(proofId) || null;
  }

  async listProofs(limit: number = 50): Promise<ProofRecord[]> {
    const state = getState();
    return Array.from(state.proofs.values())
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
      .slice(0, limit);
  }

  async deleteProof(proofId: string): Promise<boolean> {
    const state = getState();
    const existing = state.proofs.get(proofId);
    if (!existing) return false;
    unindexProofChunks(state.chunkIndexes, existing);
    state.proofs.delete(proofId);
    persistState(state);
    await this.deleteImage(proofId);
    return true;
  }

  async findByPHash(
    pHashBinary: string,
    maxHammingDistance: number = 14
  ): Promise<PHashCandidateMatch[]> {
    const state = getState();
    const candidateIds = new Set<string>();

    // Pigeonhole 16-bit chunk candidate gathering
    if (pHashBinary.length === 64) {
      for (let i = 0; i < 4; i++) {
        const chunk = pHashBinary.slice(i * 16, (i + 1) * 16);
        const bucket = state.chunkIndexes.get(i)?.get(chunk);
        if (bucket) {
          for (const id of bucket) candidateIds.add(id);
        }
      }
    }

    // Fallback scan for fuzzy matches with >3 chunk differences
    if (candidateIds.size === 0 || maxHammingDistance >= 4) {
      for (const id of state.proofs.keys()) {
        candidateIds.add(id);
      }
    }

    const matches: PHashCandidateMatch[] = [];
    for (const id of candidateIds) {
      const record = state.proofs.get(id);
      if (!record) continue;
      const metrics = comparePHashes(pHashBinary, record.pHashBinary);
      if (metrics.distance <= maxHammingDistance) {
        matches.push({ record, metrics });
      }
    }

    matches.sort((a, b) => a.metrics.distance - b.metrics.distance);
    return matches;
  }

  async searchByText(query: string): Promise<ProofRecord[]> {
    const state = getState();
    const clean = query.trim().toLowerCase();
    if (!clean) return [];

    // Direct ID or sahfee.tech/p/[id] URL match first
    const urlIdMatch = clean.match(/\/p\/([a-z0-9_-]+)/i);
    const extractedId = urlIdMatch ? urlIdMatch[1] : clean;

    const exact = state.proofs.get(extractedId);
    if (exact) return [exact];

    const results: ProofRecord[] = [];
    for (const record of state.proofs.values()) {
      if (
        record.proofId.toLowerCase() === extractedId ||
        record.itemTitle.toLowerCase().includes(clean) ||
        record.ownerLabel.toLowerCase().includes(clean)
      ) {
        results.push(record);
      }
    }
    return results;
  }

  async saveClaim(claim: TransferClaim): Promise<void> {
    const state = getState();
    state.claims.set(claim.token, claim);
    persistState(state);
  }

  async getClaim(token: string): Promise<TransferClaim | null> {
    const state = getState();
    return state.claims.get(token) || null;
  }

  async deleteClaim(token: string): Promise<void> {
    const state = getState();
    state.claims.delete(token);
    persistState(state);
  }

  async deleteClaimsByProofId(proofId: string): Promise<number> {
    const state = getState();
    let removed = 0;
    for (const [token, claim] of state.claims.entries()) {
      if (claim.proofId === proofId) {
        state.claims.delete(token);
        removed++;
      }
    }
    if (removed > 0) persistState(state);
    return removed;
  }

  async findChildProofs(masterProofId: string): Promise<ProofRecord[]> {
    const state = getState();
    const out: ProofRecord[] = [];
    for (const record of state.proofs.values()) {
      if (record.anchorProofId === masterProofId || record.parentProofId === masterProofId) {
        out.push(record);
      }
    }
    return out;
  }

  async saveVault(vault: EncryptedVaultRecord): Promise<void> {
    const state = getState();
    state.vaults.set(vault.vaultId, vault);
    persistState(state);
  }

  async getVault(vaultId: string): Promise<EncryptedVaultRecord | null> {
    const state = getState();
    return state.vaults.get(vaultId) || null;
  }

  async deleteVault(vaultId: string): Promise<boolean> {
    const state = getState();
    const existed = state.vaults.delete(vaultId);
    if (existed) persistState(state);
    return existed;
  }

  async saveChallenge(challenge: LiveChallenge): Promise<void> {
    const state = getState();
    state.challenges.set(challenge.challengeId, challenge);
    persistState(state);
  }

  async getChallenge(challengeId: string): Promise<LiveChallenge | null> {
    const state = getState();
    return state.challenges.get(challengeId) || null;
  }

  async deleteChallenge(challengeId: string): Promise<void> {
    const state = getState();
    state.challenges.delete(challengeId);
    persistState(state);
  }

  async deleteChallengesByProofId(proofId: string): Promise<number> {
    const state = getState();
    let removed = 0;
    for (const [id, ch] of state.challenges.entries()) {
      if (ch.targetProofId === proofId) {
        state.challenges.delete(id);
        removed++;
      }
    }
    if (removed > 0) persistState(state);
    return removed;
  }

  async saveAgentInvite(invite: AgentInvite): Promise<void> {
    const state = getState();
    state.agentInvites.set(invite.token, invite);
    persistState(state);
  }

  async getAgentInvite(token: string): Promise<AgentInvite | null> {
    const state = getState();
    return state.agentInvites.get(token) || null;
  }

  async deleteAgentInvite(token: string): Promise<void> {
    const state = getState();
    state.agentInvites.delete(token);
    persistState(state);
  }

  async deleteAgentInvitesByProofId(proofId: string): Promise<number> {
    const state = getState();
    let removed = 0;
    for (const [token, inv] of state.agentInvites.entries()) {
      if (inv.proofId === proofId) {
        state.agentInvites.delete(token);
        removed++;
      }
    }
    if (removed > 0) persistState(state);
    return removed;
  }

  async deleteAgentInvitesByAgentId(proofId: string, agentId: string): Promise<number> {
    const state = getState();
    let removed = 0;
    for (const [token, inv] of state.agentInvites.entries()) {
      if (inv.proofId === proofId && inv.agentId === agentId) {
        state.agentInvites.delete(token);
        removed++;
      }
    }
    if (removed > 0) persistState(state);
    return removed;
  }

  async saveCaptureSession(session: CaptureSession): Promise<void> {
    const state = getState();
    state.captureSessions.set(session.sessionId, session);
    persistState(state);
  }

  async getCaptureSession(sessionId: string): Promise<CaptureSession | null> {
    const state = getState();
    return state.captureSessions.get(sessionId) || null;
  }

  async deleteCaptureSession(sessionId: string): Promise<void> {
    const state = getState();
    state.captureSessions.delete(sessionId);
    persistState(state);
  }
}
