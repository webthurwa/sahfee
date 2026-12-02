export type ProofStatus = "verified" | "transferred" | "reported_stolen";

export interface ProofManifest {
  version: "1";
  proofId: string;
  capturedAt: string;
  sha256: string;
  pHash: string;
  itemTitle: string;
  livenessScore: number;
  issuer: string;
  keyId: string;
}

export interface SignedProof {
  manifest: ProofManifest;
  algorithm: "Ed25519";
  signature: string;
}

export interface PublicJwk {
  kty: "OKP";
  crv: "Ed25519";
  alg: "EdDSA";
  use: "sig";
  kid: string;
  x: string;
}

export interface PublicProofRecord {
  proofId: string;
  itemTitle: string;
  imageUrl: string;
  mimeType: string;
  sha256: string;
  pHashHex: string;
  pHashBinary: string;
  capturedAt: string;
  status: ProofStatus;
  ownerId: string;
  ownerLabel: string;
  transferCount: number;
  signedProof: SignedProof;
}

export interface VerifyResult {
  verdict: "authentic" | "stolen_or_reused" | "reported_stolen" | "unverified";
  headline: string;
  summary: string;
  queryPHash?: string;
  match?: {
    proof: PublicProofRecord;
    matchSource: "embedded_signature" | "phash_match" | "id_lookup";
    signatureValid: boolean;
    similarityPercent: number;
    hammingDistance: number;
    sellerMismatch: boolean;
  };
}

export function canonicalizeManifest(manifest: ProofManifest): Uint8Array;
export function extractProofFromJpeg(jpegBytes: Uint8Array): SignedProof | null;
export function verifyProofOffline(signedProof: SignedProof, publicKeyJwk: PublicJwk): Promise<boolean>;

export class SahfeeClient {
  constructor(options?: { baseUrl?: string; fetch?: typeof fetch });
  fetchPublicKeys(): Promise<{ issuer: string; keys: PublicJwk[] }>;
  getProof(proofId: string): Promise<PublicProofRecord | null>;
  verify(input: {
    imageDataUrl?: string;
    pHash?: string;
    query?: string;
    claimedSeller?: string;
  }): Promise<VerifyResult>;
  createProof(input: {
    itemTitle?: string;
    imageDataUrl: string;
    pHashHex?: string;
    ownerLabel?: string;
  }): Promise<{
    proof: PublicProofRecord;
    ownerSecret: string;
    proofUrl: string;
    selfVerifyingImageDataUrl: string;
  }>;
}
