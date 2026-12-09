import { NextRequest, NextResponse } from "next/server";
import { createLiveAnchoredBatch } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/batch
 * Verifies 1..8 gallery photos gated by 1 mandatory 2-second Live Anchor Shot.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const result = await createLiveAnchoredBatch({
      itemTitle: typeof body?.itemTitle === "string" ? body.itemTitle : "Verified Item",
      ownerLabel: typeof body?.ownerLabel === "string" ? body.ownerLabel : undefined,
      privacyMode: body?.privacyMode === "hash_only" ? "hash_only" : "standard",
      ownerSecretHash:
        typeof body?.ownerSecretHash === "string" ? body.ownerSecretHash : undefined,
      secretSalt: typeof body?.secretSalt === "string" ? body.secretSalt : undefined,
      anchor: body?.anchor,
      galleryPhotos: Array.isArray(body?.galleryPhotos) ? body.galleryPhotos : [],
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to create live-anchored batch proof";
    const status = message.includes("Duplicate")
      ? 409
      : message.includes("liveness") ||
          message.includes("match") ||
          message.includes("Select") ||
          message.includes("up to") ||
          message.includes("Anchor") ||
          message.includes("Unsupported") ||
          message.includes("exceeds")
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
