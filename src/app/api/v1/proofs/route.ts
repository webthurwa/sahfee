import { NextRequest, NextResponse } from "next/server";
import { createVerifiedProof } from "@/lib/proof/service";
import { toPublicProof } from "@/lib/proof/types";
import { getProofStorage } from "@/lib/storage";

/**
 * GET /api/v1/proofs
 * Lists recent public proofs (without owner secrets).
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 20)));
  const storage = getProofStorage();
  const records = await storage.listProofs(limit);

  return NextResponse.json(
    {
      proofs: records.map(toPublicProof),
      storageDriver: storage.driverName,
    },
    { status: 200 }
  );
}

/**
 * POST /api/v1/proofs
 * Creates a new cryptographically signed (Ed25519) photo proof, embeds the receipt
 * invisibly in the JPEG bytes, indexes its 64-bit DCT pHash, and stores the photo.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      itemTitle,
      imageDataUrl,
      pHashHex,
      ownerLabel,
      liveness,
      privacyMode,
      ownerSecretHash,
      secretSalt,
      visualDescriptor,
    } = body;

    if (!imageDataUrl || typeof imageDataUrl !== "string") {
      return NextResponse.json(
        { error: "Missing required 'imageDataUrl' field." },
        { status: 400 }
      );
    }

    const result = await createVerifiedProof({
      itemTitle: typeof itemTitle === "string" ? itemTitle : "Verified Item",
      imageDataUrl,
      pHashHex: typeof pHashHex === "string" ? pHashHex : undefined,
      ownerLabel: typeof ownerLabel === "string" ? ownerLabel : undefined,
      liveness: typeof liveness === "object" && liveness !== null ? liveness : undefined,
      privacyMode: privacyMode === "hash_only" ? "hash_only" : "standard",
      ownerSecretHash: typeof ownerSecretHash === "string" ? ownerSecretHash : undefined,
      secretSalt: typeof secretSalt === "string" ? secretSalt : undefined,
      visualDescriptor:
        typeof visualDescriptor === "object" && visualDescriptor !== null
          ? visualDescriptor
          : undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create verified proof";
    const status = message.includes("Duplicate") ? 409 : message.includes("Invalid") || message.includes("Unsupported") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
