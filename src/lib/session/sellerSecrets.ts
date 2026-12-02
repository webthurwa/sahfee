/**
 * Lightweight Local Device Session & Proof Ownership Secrets
 *
 * Zero crypto wallets, zero seed phrases, zero mandatory sign-up.
 * Stores per-proof ownership secrets locally on the creator's device so they can
 * generate one-time transfer links or report an item stolen.
 */

const SECRETS_STORAGE_KEY = "sahfee_proof_secrets_v1";
const PROFILE_STORAGE_KEY = "sahfee_seller_label_v1";

function readSecretsMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SECRETS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveOwnerSecret(proofId: string, secret: string): void {
  if (typeof window === "undefined" || !proofId || !secret) return;
  try {
    const map = readSecretsMap();
    map[proofId] = secret;
    localStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getOwnerSecret(proofId: string): string | null {
  const map = readSecretsMap();
  return map[proofId] || null;
}

export function removeOwnerSecret(proofId: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = readSecretsMap();
    delete map[proofId];
    localStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function clearAllOwnerSecrets(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(SECRETS_STORAGE_KEY);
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
