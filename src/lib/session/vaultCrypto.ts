/**
 * Sahfee Client-Side Zero-Knowledge HKDF & Passkey Vault Cryptography
 *
 * Pure WebCrypto (zero external dependencies, zero Web3 jargon):
 *  - Generates a 256-bit Master Recovery Key (MK) on-device
 *  - Derives deterministic per-proof ownerSecrets via HKDF-SHA256 so the server never sees raw secrets
 *  - Encrypts the passport keyring with AES-256-GCM before syncing to `/api/v1/vaults/[vaultId]`
 *  - Supports WebAuthn Passkey PRF wrapping (synced via Android Credential Manager / iCloud Keychain)
 *  - Encodes/decodes human-readable grouped Recovery Codes (SHF1-XXXX-...) for printable Recovery Cards
 */

const BASE32_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Crockford-like unambiguous 32-char alphabet

export interface VaultKeyringEntry {
  proofId: string;
  secretSalt?: string;
  legacySecret?: string;
  itemTitle?: string;
  createdAt?: string;
}

export interface VaultPayload {
  version: 1;
  sellerLabel: string;
  entries: VaultKeyringEntry[];
  updatedAt: string;
}

export interface PasskeySyncMeta {
  credentialId: string;
  prfSalt: string;
  wrappedMasterKey: string;
  wrappedMasterKeyIv: string;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function generateMasterKey(): Uint8Array {
  const key = new Uint8Array(32);
  crypto.getRandomValues(key);
  return key;
}

export function generateSecretSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `kds_${bytesToBase64Url(bytes)}`;
}

/**
 * Encodes a 32-byte Master Recovery Key as a readable grouped code: SHF1-XXXX-XXXX-...
 */
export function encodeRecoveryCode(masterKey: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let raw = "";
  for (let i = 0; i < masterKey.length; i++) {
    value = (value << 8) | masterKey[i];
    bits += 8;
    while (bits >= 5) {
      raw += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    raw += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  const groups = raw.match(/.{1,4}/g) || [raw];
  return `SHF1-${groups.join("-")}`;
}

/**
 * Decodes a Recovery Code (or `sahfee-recovery:v1:...` QR payload) back to a 32-byte Master Key.
 */
export function decodeRecoveryCode(input: string): Uint8Array {
  const stripped = input
    .trim()
    .toUpperCase()
    .replace(/^SAHFEE-RECOVERY:V1:/, "")
    .replace(/^SHF1-?/, "")
    .replace(/[^A-Z2-9]/g, "");

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < stripped.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(stripped[i]);
    if (idx === -1) {
      throw new Error("Invalid character in Recovery Code.");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  if (bytes.length < 32) {
    throw new Error("Recovery Code is incomplete or invalid.");
  }
  return new Uint8Array(bytes.slice(0, 32));
}

export function formatRecoveryQrPayload(masterKey: Uint8Array): string {
  return `sahfee-recovery:v1:${encodeRecoveryCode(masterKey)}`;
}

async function hkdfDeriveBytes(
  ikm: Uint8Array,
  salt: string,
  info: string,
  lengthBytes: number = 32
): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey("raw", toArrayBuffer(ikm), "HKDF", false, [
    "deriveBits",
  ]);
  const enc = new TextEncoder();
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode(salt),
      info: enc.encode(info),
    },
    baseKey,
    lengthBytes * 8
  );
  return new Uint8Array(bits);
}

export async function sha256HexString(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Deterministically derives a per-proof ownerSecret and its SHA-256 hash using HKDF-SHA256.
 * Only `ownerSecretHash` is sent to Sahfee servers at creation time.
 */
export async function deriveOwnerSecretFromMaster(
  masterKey: Uint8Array,
  secretSalt: string
): Promise<{ ownerSecret: string; ownerSecretHash: string }> {
  const derived = await hkdfDeriveBytes(masterKey, "sahfee-owner-v1", secretSalt, 32);
  const ownerSecret = bytesToBase64Url(derived);
  const ownerSecretHash = await sha256HexString(ownerSecret);
  return { ownerSecret, ownerSecretHash };
}

/**
 * Derives opaque vaultId, vaultAuthToken, and AES-256-GCM key from the Master Key.
 */
export async function deriveVaultCredentials(masterKey: Uint8Array): Promise<{
  vaultId: string;
  vaultAuthToken: string;
  aesKey: CryptoKey;
}> {
  const idBytes = await hkdfDeriveBytes(masterKey, "sahfee-vault-id-v1", "vault-id", 16);
  const vaultId = `vlt_${bytesToHex(idBytes).slice(0, 20)}`;

  const authBytes = await hkdfDeriveBytes(masterKey, "sahfee-vault-auth-v1", vaultId, 32);
  const vaultAuthToken = bytesToBase64Url(authBytes);

  const encBytes = await hkdfDeriveBytes(masterKey, "sahfee-vault-enc-v1", "aes-gcm-256", 32);
  const aesKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(encBytes),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );

  return { vaultId, vaultAuthToken, aesKey };
}

export async function encryptVaultPayload(
  aesKey: CryptoKey,
  payload: VaultPayload
): Promise<{ ciphertext: string; iv: string }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(plain)
  );
  return {
    ciphertext: bytesToBase64Url(new Uint8Array(encrypted)),
    iv: bytesToBase64Url(iv),
  };
}

export async function decryptVaultPayload(
  aesKey: CryptoKey,
  ciphertext: string,
  iv: string
): Promise<VaultPayload> {
  const cipherBytes = base64UrlToBytes(ciphertext);
  const ivBytes = base64UrlToBytes(iv);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(ivBytes) },
    aesKey,
    toArrayBuffer(cipherBytes)
  );
  const text = new TextDecoder().decode(decrypted);
  return JSON.parse(text) as VaultPayload;
}

export async function syncEncryptedVaultToServer(
  masterKey: Uint8Array,
  payload: VaultPayload,
  passkeyMeta?: PasskeySyncMeta
): Promise<{ vaultId: string; version: number }> {
  const { vaultId, vaultAuthToken, aesKey } = await deriveVaultCredentials(masterKey);
  const { ciphertext, iv } = await encryptVaultPayload(aesKey, payload);

  const res = await fetch(`/api/v1/vaults/${encodeURIComponent(vaultId)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "x-sahfee-vault-token": vaultAuthToken,
    },
    body: JSON.stringify({
      ciphertext,
      iv,
      ...(passkeyMeta
        ? {
            passkeyCredentialId: passkeyMeta.credentialId,
            passkeyPrfSalt: passkeyMeta.prfSalt,
            wrappedMasterKey: passkeyMeta.wrappedMasterKey,
            wrappedMasterKeyIv: passkeyMeta.wrappedMasterKeyIv,
          }
        : {}),
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Could not sync encrypted backup.");
  }

  return { vaultId, version: data.vault?.version ?? 1 };
}

export async function fetchAndDecryptVault(
  masterKey: Uint8Array
): Promise<{ vaultId: string; payload: VaultPayload } | null> {
  const { vaultId, aesKey } = await deriveVaultCredentials(masterKey);
  const res = await fetch(`/api/v1/vaults/${encodeURIComponent(vaultId)}`, {
    cache: "no-store",
  });
  if (res.status === 404) return null;
  const data = await res.json();
  if (!res.ok || !data.vault?.ciphertext || !data.vault?.iv) {
    throw new Error(data.error || "Could not retrieve encrypted backup.");
  }
  const payload = await decryptVaultPayload(aesKey, data.vault.ciphertext, data.vault.iv);
  return { vaultId, payload };
}

/**
 * Enables OS-synced Passkey Backup via WebAuthn PRF extension (Chrome/Android Credential Manager,
 * Safari 18+, Edge). Gracefully degrades when a browser does not support WebAuthn PRF.
 */
export async function registerPasskeySync(
  masterKey: Uint8Array,
  sellerLabel: string
): Promise<
  | { supported: true; meta: PasskeySyncMeta; vaultId: string }
  | { supported: false; reason: string }
> {
  if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) {
    return {
      supported: false,
      reason: "Passkeys are not supported in this browser. Use the Printable Recovery Card instead.",
    };
  }

  try {
    const chRes = await fetch("/api/v1/vaults/challenge", { method: "POST" });
    const chData = await chRes.json();
    const challengeBytes = base64UrlToBytes(chData.challenge);
    const prfSaltBytes = base64UrlToBytes(chData.prfSalt);
    const { vaultId } = await deriveVaultCredentials(masterKey);

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: toArrayBuffer(challengeBytes),
        rp: {
          name: "Sahfee",
          id: window.location.hostname,
        },
        user: {
          id: toArrayBuffer(new TextEncoder().encode(vaultId)),
          name: `${sellerLabel || "Sahfee Seller"} (${vaultId.slice(0, 10)})`,
          displayName: sellerLabel || "Sahfee Seller",
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 }, // ES256
          { type: "public-key", alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "preferred",
        },
        timeout: 60000,
        extensions: {
          prf: {
            eval: {
              first: toArrayBuffer(prfSaltBytes),
            },
          },
        } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      return { supported: false, reason: "Passkey setup was cancelled." };
    }

    const extResults = credential.getClientExtensionResults() as {
      prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
    };

    const prfFirst = extResults?.prf?.results?.first;
    if (!prfFirst) {
      return {
        supported: false,
        reason:
          "Your browser created a Passkey but does not yet expose hardware PRF key derivation. Your Recovery Card works everywhere as a full backup.",
      };
    }

    const wrapKey = await crypto.subtle.importKey(
      "raw",
      prfFirst,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );
    const wrapIv = new Uint8Array(12);
    crypto.getRandomValues(wrapIv);
    const wrapped = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(wrapIv) },
      wrapKey,
      toArrayBuffer(masterKey)
    );

    const meta: PasskeySyncMeta = {
      credentialId: bytesToBase64Url(new Uint8Array(credential.rawId)),
      prfSalt: chData.prfSalt,
      wrappedMasterKey: bytesToBase64Url(new Uint8Array(wrapped)),
      wrappedMasterKeyIv: bytesToBase64Url(wrapIv),
    };

    return { supported: true, meta, vaultId };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Passkey registration cancelled.";
    return { supported: false, reason: message };
  }
}

/**
 * Restores a Master Recovery Key + E2EE vault using a synced Passkey on a new/wiped device.
 */
export async function restoreMasterKeyWithPasskey(
  vaultIdHint?: string
): Promise<{ masterKey: Uint8Array; vaultId: string; payload: VaultPayload }> {
  if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) {
    throw new Error("Passkeys are not supported on this browser.");
  }

  const chRes = await fetch("/api/v1/vaults/challenge", { method: "POST" });
  const chData = await chRes.json();
  const challengeBytes = base64UrlToBytes(chData.challenge);

  // If a vaultId hint is known, retrieve its stored PRF salt + wrapped Master Key first
  let prfSaltStr: string | undefined;
  let wrappedMasterKey: string | undefined;
  let wrappedMasterKeyIv: string | undefined;
  const resolvedVaultId = vaultIdHint?.trim();

  if (resolvedVaultId) {
    const vRes = await fetch(`/api/v1/vaults/${encodeURIComponent(resolvedVaultId)}`, {
      cache: "no-store",
    });
    if (vRes.ok) {
      const vData = await vRes.json();
      prfSaltStr = vData.vault?.passkeyPrfSalt;
      wrappedMasterKey = vData.vault?.wrappedMasterKey;
      wrappedMasterKeyIv = vData.vault?.wrappedMasterKeyIv;
    }
  }

  if (!prfSaltStr || !wrappedMasterKey || !wrappedMasterKeyIv || !resolvedVaultId) {
    throw new Error(
      "Enter your Vault ID or use your Printable Recovery Card to restore on a brand-new device."
    );
  }

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: toArrayBuffer(challengeBytes),
      rpId: window.location.hostname,
      userVerification: "preferred",
      timeout: 60000,
      extensions: {
        prf: {
          eval: {
            first: toArrayBuffer(base64UrlToBytes(prfSaltStr)),
          },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error("Passkey sign-in was cancelled.");
  }

  const extResults = assertion.getClientExtensionResults() as {
    prf?: { results?: { first?: ArrayBuffer } };
  };
  const prfFirst = extResults?.prf?.results?.first;
  if (!prfFirst) {
    throw new Error("Browser did not return Passkey PRF output. Use your Recovery Card instead.");
  }

  const unwrapKey = await crypto.subtle.importKey(
    "raw",
    prfFirst,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );
  const rawMk = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(wrappedMasterKeyIv)) },
    unwrapKey,
    toArrayBuffer(base64UrlToBytes(wrappedMasterKey))
  );

  const masterKey = new Uint8Array(rawMk);
  const restored = await fetchAndDecryptVault(masterKey);
  if (!restored) {
    throw new Error("Encrypted backup vault was not found on the server.");
  }
  return { masterKey, vaultId: restored.vaultId, payload: restored.payload };
}
