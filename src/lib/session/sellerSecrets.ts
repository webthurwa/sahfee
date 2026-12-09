/**
 * Local Device Session, HKDF Master Key Derivation & E2EE Passkey Vault Manager
 *
 * Zero crypto wallets, zero seed phrases, zero mandatory sign-up.
 * - Automatically maintains a client-side 256-bit Master Recovery Key (MK) for HKDF ownership secrets.
 * - Preserves full backwards compatibility with legacy per-proof random secrets.
 * - Syncs an AES-256-GCM encrypted keyring to `/api/v1/vaults/[vaultId]` when backup is enabled.
 * - Supports cascading "Delete All My Data" (`POST /api/v1/proofs/erase`) and Hash-Only default mode.
 */

import type { PrivacyMode } from "../proof/types";
import {
  PasskeySyncMeta,
  VaultKeyringEntry,
  VaultPayload,
  base64UrlToBytes,
  bytesToBase64Url,
  decodeRecoveryCode,
  deriveOwnerSecretFromMaster,
  deriveVaultCredentials,
  encodeRecoveryCode,
  fetchAndDecryptVault,
  formatRecoveryQrPayload,
  generateMasterKey,
  generateSecretSalt,
  registerPasskeySync,
  restoreMasterKeyWithPasskey,
  syncEncryptedVaultToServer,
} from "./vaultCrypto";

const SECRETS_STORAGE_KEY = "sahfee_proof_secrets_v1";
const SALTS_STORAGE_KEY = "sahfee_proof_salts_v1";
const MASTER_KEY_STORAGE_KEY = "sahfee_master_key_v1";
const PROFILE_STORAGE_KEY = "sahfee_seller_label_v1";
const PRIVACY_MODE_STORAGE_KEY = "sahfee_privacy_mode_v1";
const VAULT_META_STORAGE_KEY = "sahfee_vault_meta_v1";

export interface LocalVaultStatus {
  hasMasterKey: boolean;
  vaultId: string | null;
  passkeyEnabled: boolean;
  cloudSynced: boolean;
  lastSyncedAt: string | null;
  secretCount: number;
}

interface StoredVaultMeta {
  vaultId?: string;
  passkeyEnabled?: boolean;
  cloudSynced?: boolean;
  lastSyncedAt?: string;
  passkeyMeta?: PasskeySyncMeta;
}

function readJsonMap(key: string): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function readVaultMeta(): StoredVaultMeta {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(VAULT_META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredVaultMeta) : {};
  } catch {
    return {};
  }
}

function writeVaultMeta(meta: StoredVaultMeta): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(VAULT_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

export function getOrCreateMasterKey(): Uint8Array | null {
  if (typeof window === "undefined" || !window.crypto?.getRandomValues) return null;
  try {
    const existing = localStorage.getItem(MASTER_KEY_STORAGE_KEY);
    if (existing) {
      const bytes = base64UrlToBytes(existing);
      if (bytes.length === 32) return bytes;
    }
    const fresh = generateMasterKey();
    localStorage.setItem(MASTER_KEY_STORAGE_KEY, bytesToBase64Url(fresh));
    return fresh;
  } catch {
    return null;
  }
}

export function getMasterKeyRecoveryDetails(): {
  recoveryCode: string;
  qrPayload: string;
} | null {
  const mk = getOrCreateMasterKey();
  if (!mk) return null;
  return {
    recoveryCode: encodeRecoveryCode(mk),
    qrPayload: formatRecoveryQrPayload(mk),
  };
}

/**
 * Pre-generates a zero-knowledge HKDF ownerSecretHash + secretSalt before creating or claiming a proof.
 * The plaintext `ownerSecret` never leaves the device during proof creation.
 */
export async function prepareHkdfOwnership(): Promise<{
  ownerSecret: string;
  ownerSecretHash: string;
  secretSalt: string;
} | null> {
  if (typeof window === "undefined" || !window.crypto?.subtle) return null;
  const mk = getOrCreateMasterKey();
  if (!mk) return null;
  const secretSalt = generateSecretSalt();
  const { ownerSecret, ownerSecretHash } = await deriveOwnerSecretFromMaster(mk, secretSalt);
  return { ownerSecret, ownerSecretHash, secretSalt };
}

export function saveOwnerSecret(proofId: string, secret: string, secretSalt?: string): void {
  if (typeof window === "undefined" || !proofId || !secret) return;
  try {
    const map = readJsonMap(SECRETS_STORAGE_KEY);
    map[proofId] = secret;
    localStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(map));

    if (secretSalt) {
      const salts = readJsonMap(SALTS_STORAGE_KEY);
      salts[proofId] = secretSalt;
      localStorage.setItem(SALTS_STORAGE_KEY, JSON.stringify(salts));
    }

    // Background E2EE sync if cloud backup / Passkey sync is enabled
    const meta = readVaultMeta();
    if (meta.cloudSynced) {
      void syncLocalVaultNow().catch(() => {});
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getOwnerSecret(proofId: string): string | null {
  const map = readJsonMap(SECRETS_STORAGE_KEY);
  return map[proofId] || null;
}

export function listAllOwnerSecrets(): Array<{ proofId: string; ownerSecret: string }> {
  const map = readJsonMap(SECRETS_STORAGE_KEY);
  return Object.entries(map).map(([proofId, ownerSecret]) => ({ proofId, ownerSecret }));
}

export function removeOwnerSecret(proofId: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = readJsonMap(SECRETS_STORAGE_KEY);
    delete map[proofId];
    localStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(map));

    const salts = readJsonMap(SALTS_STORAGE_KEY);
    if (salts[proofId]) {
      delete salts[proofId];
      localStorage.setItem(SALTS_STORAGE_KEY, JSON.stringify(salts));
    }

    const meta = readVaultMeta();
    if (meta.cloudSynced) {
      void syncLocalVaultNow().catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function clearAllOwnerSecrets(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(SECRETS_STORAGE_KEY);
  localStorage.removeItem(SALTS_STORAGE_KEY);
  localStorage.removeItem(MASTER_KEY_STORAGE_KEY);
  localStorage.removeItem(VAULT_META_STORAGE_KEY);
  localStorage.removeItem(PROFILE_STORAGE_KEY);
}

export function getSellerLabel(): string {
  if (typeof window === "undefined") return "Verified Seller";
  return localStorage.getItem(PROFILE_STORAGE_KEY) || "Verified Seller";
}

export function setSellerLabel(label: string): void {
  if (typeof window === "undefined") return;
  const clean = label.trim().slice(0, 80);
  if (clean) {
    localStorage.setItem(PROFILE_STORAGE_KEY, clean);
  } else {
    localStorage.removeItem(PROFILE_STORAGE_KEY);
  }
}

export function getDefaultPrivacyMode(): PrivacyMode {
  if (typeof window === "undefined") return "standard";
  return localStorage.getItem(PRIVACY_MODE_STORAGE_KEY) === "hash_only"
    ? "hash_only"
    : "standard";
}

export function setDefaultPrivacyMode(mode: PrivacyMode): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(PRIVACY_MODE_STORAGE_KEY, mode);
}

export function getLocalVaultStatus(): LocalVaultStatus {
  if (typeof window === "undefined") {
    return {
      hasMasterKey: false,
      vaultId: null,
      passkeyEnabled: false,
      cloudSynced: false,
      lastSyncedAt: null,
      secretCount: 0,
    };
  }
  const meta = readVaultMeta();
  const secrets = readJsonMap(SECRETS_STORAGE_KEY);
  return {
    hasMasterKey: Boolean(localStorage.getItem(MASTER_KEY_STORAGE_KEY)),
    vaultId: meta.vaultId || null,
    passkeyEnabled: Boolean(meta.passkeyEnabled),
    cloudSynced: Boolean(meta.cloudSynced),
    lastSyncedAt: meta.lastSyncedAt || null,
    secretCount: Object.keys(secrets).length,
  };
}

function buildCurrentVaultPayload(): VaultPayload {
  const secrets = readJsonMap(SECRETS_STORAGE_KEY);
  const salts = readJsonMap(SALTS_STORAGE_KEY);
  const entries: VaultKeyringEntry[] = Object.entries(secrets).map(([proofId, secret]) => {
    if (salts[proofId]) {
      return { proofId, secretSalt: salts[proofId] };
    }
    return { proofId, legacySecret: secret };
  });

  return {
    version: 1,
    sellerLabel: getSellerLabel(),
    entries,
    updatedAt: new Date().toISOString(),
  };
}

export async function syncLocalVaultNow(passkeyMeta?: PasskeySyncMeta): Promise<{
  vaultId: string;
  version: number;
}> {
  const mk = getOrCreateMasterKey();
  if (!mk) throw new Error("WebCrypto is unavailable on this browser.");

  const existingMeta = readVaultMeta();
  const payload = buildCurrentVaultPayload();
  const synced = await syncEncryptedVaultToServer(
    mk,
    payload,
    passkeyMeta || existingMeta.passkeyMeta
  );

  writeVaultMeta({
    ...existingMeta,
    vaultId: synced.vaultId,
    cloudSynced: true,
    passkeyEnabled: Boolean(passkeyMeta || existingMeta.passkeyEnabled),
    passkeyMeta: passkeyMeta || existingMeta.passkeyMeta,
    lastSyncedAt: new Date().toISOString(),
  });

  return synced;
}

export async function activatePasskeyBackup(): Promise<
  | { success: true; vaultId: string; passkeyEnabled: true }
  | { success: false; fallbackSynced: boolean; vaultId?: string; message: string }
> {
  const mk = getOrCreateMasterKey();
  if (!mk) {
    return {
      success: false,
      fallbackSynced: false,
      message: "Secure key generation is unavailable in this browser context.",
    };
  }

  const reg = await registerPasskeySync(mk, getSellerLabel());
  if (reg.supported) {
    await syncLocalVaultNow(reg.meta);
    return { success: true, vaultId: reg.vaultId, passkeyEnabled: true };
  }

  // Fallback: still sync the encrypted vault so the Printable Recovery Card restores everything
  try {
    const synced = await syncLocalVaultNow();
    return {
      success: false,
      fallbackSynced: true,
      vaultId: synced.vaultId,
      message: reg.reason,
    };
  } catch {
    return {
      success: false,
      fallbackSynced: false,
      message: reg.reason,
    };
  }
}

async function hydrateLocalFromVaultPayload(
  masterKey: Uint8Array,
  vaultId: string,
  payload: VaultPayload
): Promise<number> {
  localStorage.setItem(MASTER_KEY_STORAGE_KEY, bytesToBase64Url(masterKey));
  if (payload.sellerLabel) {
    setSellerLabel(payload.sellerLabel);
  }

  const secrets = readJsonMap(SECRETS_STORAGE_KEY);
  const salts = readJsonMap(SALTS_STORAGE_KEY);
  let restoredCount = 0;

  for (const entry of payload.entries || []) {
    if (entry.secretSalt) {
      const derived = await deriveOwnerSecretFromMaster(masterKey, entry.secretSalt);
      secrets[entry.proofId] = derived.ownerSecret;
      salts[entry.proofId] = entry.secretSalt;
      restoredCount++;
    } else if (entry.legacySecret) {
      secrets[entry.proofId] = entry.legacySecret;
      restoredCount++;
    }
  }

  localStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(secrets));
  localStorage.setItem(SALTS_STORAGE_KEY, JSON.stringify(salts));
  writeVaultMeta({
    ...readVaultMeta(),
    vaultId,
    cloudSynced: true,
    lastSyncedAt: new Date().toISOString(),
  });

  return restoredCount;
}

export async function restoreFromRecoveryCode(code: string): Promise<{
  restoredCount: number;
  vaultId: string;
}> {
  const mk = decodeRecoveryCode(code);
  const remote = await fetchAndDecryptVault(mk);
  if (!remote) {
    // Still install the Master Key locally so future captures share the same recovery key
    const { vaultId } = await deriveVaultCredentials(mk);
    localStorage.setItem(MASTER_KEY_STORAGE_KEY, bytesToBase64Url(mk));
    writeVaultMeta({ vaultId, cloudSynced: false });
    return { restoredCount: 0, vaultId };
  }

  const restoredCount = await hydrateLocalFromVaultPayload(mk, remote.vaultId, remote.payload);
  return { restoredCount, vaultId: remote.vaultId };
}

export async function restoreFromPasskey(vaultIdHint?: string): Promise<{
  restoredCount: number;
  vaultId: string;
}> {
  const res = await restoreMasterKeyWithPasskey(vaultIdHint || readVaultMeta().vaultId);
  const restoredCount = await hydrateLocalFromVaultPayload(
    res.masterKey,
    res.vaultId,
    res.payload
  );
  writeVaultMeta({
    ...readVaultMeta(),
    passkeyEnabled: true,
  });
  return { restoredCount, vaultId: res.vaultId };
}

/**
 * Returns vault deletion credentials if a synced vault exists on this device.
 */
export async function getVaultDeletionCredentials(): Promise<{
  vaultId: string;
  vaultAuthToken: string;
} | null> {
  if (typeof window === "undefined" || !window.crypto?.subtle) return null;
  const existing = localStorage.getItem(MASTER_KEY_STORAGE_KEY);
  if (!existing) return null;
  try {
    const mk = base64UrlToBytes(existing);
    if (mk.length !== 32) return null;
    const { vaultId, vaultAuthToken } = await deriveVaultCredentials(mk);
    return { vaultId, vaultAuthToken };
  } catch {
    return null;
  }
}
