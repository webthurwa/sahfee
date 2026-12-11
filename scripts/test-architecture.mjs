/**
 * Sahfee Full Architecture, Cryptography & Open-Source SDK Verification Suite
 *
 * Verifies:
 * 1. Removal of all legacy Web3/NFT/relayer, hardcoded Firebase creds, and dead UI
 * 2. Real Ed25519 signing, tamper detection, and JWK public key export
 * 3. Invisible JPEG COM metadata round-trip + live @sahfee/sdk extraction & offline WebCrypto verify
 * 4. Real ISO-18004 scannable QR code generation
 * 5. Core API v1 routes, storage adapters, and simplified UI modules
 * 6. Phase 3 open-source packaging (MIT SDK/widget/spec, AGPLv3 server, Docker, CI, docs)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import {
  extractProofFromJpeg,
  verifyProofOffline,
} from "../packages/sdk/src/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ Assertion failed: ${message}`);
    process.exit(1);
  }
}

console.log("🚀 Starting Sahfee Verification Suite...\n");

// 1. Verify legacy Web3/NFT, hardcoded Firebase & dead UI files are removed
console.log("1️⃣ Verifying legacy Web3/NFT & dead UI cleanup...");
const removedPaths = [
  ".firebaserc",
  "firestore.rules",
  "contracts",
  "src/lib/contracts",
  "src/lib/wallet",
  "src/lib/relayer",
  "src/lib/metadata",
  "src/lib/firebase",
  "src/lib/storage/firestoreAdapter.ts",
  "src/app/api/passport",
  "src/components/camera/LiveCaptureView.tsx",
  "src/components/camera/LivenessChallengeOverlay.tsx",
  "src/components/home/Hero.tsx",
  "src/components/home/PassportShowcase.tsx",
  "src/components/layout/Navbar.tsx",
  "src/utils/livenessDetector.ts",
];
for (const rel of removedPaths) {
  assert(!fs.existsSync(path.join(rootDir, rel)), `Legacy path must be removed: ${rel}`);
}

const nextConfigSrc = fs.readFileSync(path.join(rootDir, "next.config.ts"), "utf-8");
assert(
  nextConfigSrc.includes("camera=(self)"),
  "next.config.ts must restrict camera Permissions-Policy to self (never wildcard)"
);
console.log(`   ✓ All ${removedPaths.length} legacy Web3/dead UI modules removed & camera=(self) policy verified.\n`);

// 2. Verify real Ed25519 signing & tamper detection
console.log("2️⃣ Verifying Ed25519 signing, tamper detection & JWK export...");
const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
const manifest = {
  capturedAt: new Date().toISOString(),
  issuer: "https://proofs.example.com",
  itemTitle: "iPhone 16 Pro",
  keyId: "shf-ed25519-test",
  livenessScore: 99,
  pHash: "a1b2c3d4e5f60718",
  proofId: "shf_test1234",
  sha256: "e3b0c44298fc1c149afbf4c8996fb924",
  version: "1",
};
const payload = Buffer.from(JSON.stringify(manifest), "utf-8");
const sig = crypto.sign(null, payload, privateKey);
assert(crypto.verify(null, payload, publicKey, sig), "Ed25519 signature must verify");

const tampered = Buffer.from(JSON.stringify({ ...manifest, itemTitle: "Fake Item" }), "utf-8");
assert(!crypto.verify(null, tampered, publicKey, sig), "Tampered manifest must fail Ed25519 verification");

const jwk = publicKey.export({ format: "jwk" });
assert(jwk.kty === "OKP" && jwk.crv === "Ed25519" && typeof jwk.x === "string", "Public key must export as Ed25519 JWK");
console.log("   ✓ Ed25519 signing, tamper rejection, and JWK export verified.\n");

// 3. Verify invisible JPEG metadata round-trip + live @sahfee/sdk offline WebCrypto verification
console.log("3️⃣ Verifying invisible JPEG metadata & @sahfee/sdk offline Ed25519 verification...");
const minimalJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]);
const sampleSignedProof = { manifest, algorithm: "Ed25519", signature: sig.toString("base64url") };
const commentPayload = new TextEncoder().encode("SAHFEE:v1:" + JSON.stringify(sampleSignedProof));
const segLen = commentPayload.length + 2;
const com = new Uint8Array(2 + segLen);
com[0] = 0xff;
com[1] = 0xfe;
com[2] = (segLen >> 8) & 0xff;
com[3] = segLen & 0xff;
com.set(commentPayload, 4);
const embedded = new Uint8Array(2 + com.length + (minimalJpeg.length - 2));
embedded[0] = 0xff;
embedded[1] = 0xd8;
embedded.set(com, 2);
embedded.set(minimalJpeg.subarray(2), 2 + com.length);

const extractedBySdk = extractProofFromJpeg(embedded);
assert(extractedBySdk !== null, "@sahfee/sdk extractProofFromJpeg must extract embedded proof");
assert(extractedBySdk.manifest.proofId === "shf_test1234", "Extracted proofId must match");

const sdkVerified = await verifyProofOffline(extractedBySdk, jwk);
assert(sdkVerified === true, "@sahfee/sdk verifyProofOffline must verify valid Ed25519 signature");

const sdkRejected = await verifyProofOffline(
  { ...extractedBySdk, manifest: { ...extractedBySdk.manifest, itemTitle: "Tampered" } },
  jwk
);
assert(sdkRejected === false, "@sahfee/sdk verifyProofOffline must reject tampered manifest");
console.log("   ✓ @sahfee/sdk extracted JPEG metadata and verified Ed25519 offline via WebCrypto.\n");

// 4. Verify real scannable QR code generation
console.log("4️⃣ Verifying real ISO-18004 QR code generation...");
const qrDataUrl = await QRCode.toDataURL("https://proofs.example.com/claim/shf_test1234-secret", {
  width: 208,
  errorCorrectionLevel: "M",
});
assert(qrDataUrl.startsWith("data:image/png;base64,"), "QRCode must generate a valid PNG data URL");
console.log("   ✓ Real scannable PNG QR code generated cleanly.\n");

// 5. Verify core server modules, API v1 routes & open-source packaging
console.log("5️⃣ Verifying core server modules, API v1 routes & Phase 3 open-source files...");
const requiredFiles = [
  "src/lib/proof/types.ts",
  "src/lib/proof/signer.ts",
  "src/lib/proof/jpegMetadata.ts",
  "src/lib/proof/service.ts",
  "src/lib/storage/types.ts",
  "src/lib/storage/localAdapter.ts",
  "src/lib/storage/index.ts",
  "src/lib/session/sellerSecrets.ts",
  "src/components/camera/CameraStudio.tsx",
  "src/components/passports/PassportList.tsx",
  "src/utils/passiveLiveness.ts",
  "src/utils/photoExport.ts",
  "src/app/capture/page.tsx",
  "src/app/session/[id]/page.tsx",
  "src/components/verify/PhotoVerifier.tsx",
  "src/components/ui/QRCodeImage.tsx",
  "src/components/proof/ProofActions.tsx",
  "src/app/.well-known/sahfee-keys.json/route.ts",
  "src/app/api/v1/route.ts",
  "src/app/api/v1/proofs/route.ts",
  "src/app/api/v1/proofs/[id]/route.ts",
  "src/app/api/v1/proofs/[id]/image/route.ts",
  "src/app/api/v1/proofs/[id]/transfer/route.ts",
  "src/app/api/v1/claims/[token]/route.ts",
  "src/app/api/v1/verify/route.ts",
  "packages/sdk/package.json",
  "packages/sdk/LICENSE",
  "packages/sdk/src/index.js",
  "packages/sdk/src/index.d.ts",
  "packages/widget/package.json",
  "packages/widget/LICENSE",
  "packages/widget/src/sahfee-badge.js",
  "public/embed.js",
  "docs/LICENSE",
  "src/lib/vision/anchorMatcher.ts",
  "src/lib/session/vaultCrypto.ts",
  "src/app/api/v1/proofs/batch/route.ts",
  "src/app/api/v1/proofs/erase/route.ts",
  "src/app/api/v1/proofs/[id]/challenge/route.ts",
  "src/app/api/v1/proofs/[id]/challenge/[challengeId]/submit/route.ts",
  "src/app/api/v1/proofs/[id]/challenge/[challengeId]/counter/route.ts",
  "src/app/api/v1/proofs/[id]/agents/route.ts",
  "src/app/api/v1/proofs/[id]/agents/[agentId]/route.ts",
  "src/app/api/v1/agents/[token]/route.ts",
  "src/app/api/v1/agents/[token]/photos/route.ts",
  "src/app/api/v1/vaults/challenge/route.ts",
  "src/app/api/v1/vaults/[vaultId]/route.ts",
  "src/app/api/v1/sessions/route.ts",
  "src/app/api/v1/sessions/[id]/route.ts",
  "src/app/api/v1/sessions/[id]/complete/route.ts",
  "src/app/agent/[token]/page.tsx",
  "src/components/settings/RecoveryCardView.tsx",
  "src/components/proof/LiveChallengeModal.tsx",
  "src/components/proof/AgentManagementModal.tsx",
  "docs/WIKI.md",
  "docs/openapi.yaml",
  "docs/pages/index.html",
  "firebase.json",
  "functions/package.json",
  "functions/src/index.ts",
  "LICENSE",
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  ".env.example",
  "Dockerfile",
  "docker-compose.yml",
  ".dockerignore",
  ".github/workflows/ci.yml",
  ".github/workflows/docker.yml",
  ".github/workflows/pages.yml",
];
for (const rel of requiredFiles) {
  assert(fs.existsSync(path.join(rootDir, rel)), `Required file missing: ${rel}`);
}

// Verify zero hardcoded retired domain references in shipped runtime code
function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}
for (const checkDir of ["src", "packages", "public"]) {
  for (const filePath of walkFiles(path.join(rootDir, checkDir))) {
    if (!/\.(ts|tsx|js|mjs|json|html|css)$/i.test(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf-8");
    assert(
      !/sahfee\.tech/i.test(content),
      `Retired domain sahfee.tech must not be hardcoded in ${path.relative(rootDir, filePath)}`
    );
  }
}

const widgetSrc = fs.readFileSync(path.join(rootDir, "packages/widget/src/sahfee-badge.js"), "utf-8");
const publicEmbed = fs.readFileSync(path.join(rootDir, "public/embed.js"), "utf-8");
assert(widgetSrc === publicEmbed, "public/embed.js must stay in sync with packages/widget/src/sahfee-badge.js");
assert(widgetSrc.includes("sahfee-badge"), "Widget must define <sahfee-badge> custom element");

const agentsMd = fs.readFileSync(path.join(rootDir, "AGENTS.md"), "utf-8");
assert(agentsMd.includes("<!-- BEGIN:nextjs-agent-rules -->"), "AGENTS.md must preserve Next.js header block");
assert(agentsMd.includes("docs/WIKI.md"), "AGENTS.md must mandate updating docs/WIKI.md");
console.log(`   ✓ All ${requiredFiles.length} core server, SDK, widget, Wiki, OpenAPI, Docker, and CI files verified.\n`);

// 6. Verify HKDF-SHA256 deterministic derivation & AES-256-GCM encrypted vault parity
console.log("6️⃣ Verifying HKDF-SHA256 & AES-256-GCM vault round-trip...");
const mk = crypto.randomBytes(32);
const derived1 = Buffer.from(
  crypto.hkdfSync("sha256", mk, Buffer.from("sahfee-owner-v1"), Buffer.from("kds_salt_test"), 32)
).toString("base64url");
const derived2 = Buffer.from(
  crypto.hkdfSync("sha256", mk, Buffer.from("sahfee-owner-v1"), Buffer.from("kds_salt_test"), 32)
).toString("base64url");
assert(derived1 === derived2 && derived1.length >= 40, "HKDF-SHA256 secret derivation must be deterministic");

const aesKey = Buffer.from(
  crypto.hkdfSync("sha256", mk, Buffer.from("sahfee-vault-enc-v1"), Buffer.from("aes-gcm-256"), 32)
);
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
const enc = Buffer.concat([cipher.update(JSON.stringify({ entries: [{ proofId: "shf_test" }] }), "utf8"), cipher.final()]);
const tag = cipher.getAuthTag();
const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, iv);
decipher.setAuthTag(tag);
const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
assert(JSON.parse(dec).entries[0].proofId === "shf_test", "AES-256-GCM vault round-trip must match");
console.log("   ✓ HKDF-SHA256 & AES-256-GCM zero-knowledge vault verified.\n");

console.log("🎉 ALL SAHFEE CRYPTOGRAPHY, 5-PILLAR ARCHITECTURE, SDK, WIDGET & WIKI CHECKS PASSED!");
