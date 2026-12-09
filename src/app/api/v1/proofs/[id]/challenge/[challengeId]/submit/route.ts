import { NextRequest, NextResponse } from "next/server";
import { submitLiveChallenge } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/[id]/challenge/[challengeId]/submit
 * Submits a live camera counter-proof proving physical possession of the disputed item.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; challengeId: string }> }
) {
  try {
    const { id, challengeId } = await params;
    const body = await req.json();

    if (!body?.imageDataUrl || typeof body.imageDataUrl !== "string") {
      return NextResponse.json(
        { error: "Missing required 'imageDataUrl' live photo." },
        { status: 400 }
      );
    }

    const result = await submitLiveChallenge({
      proofId: id,
      challengeId,
      imageDataUrl: body.imageDataUrl,
      pHashHex: typeof body?.pHashHex === "string" ? body.pHashHex : undefined,
      liveness: typeof body?.liveness === "object" ? body.liveness : undefined,
      visualDescriptor:
        typeof body?.visualDescriptor === "object" ? body.visualDescriptor : undefined,
      originalImageDataUrl:
        typeof body?.originalImageDataUrl === "string" ? body.originalImageDataUrl : undefined,
      ownerLabel: typeof body?.ownerLabel === "string" ? body.ownerLabel : undefined,
      ownerSecretHash:
        typeof body?.ownerSecretHash === "string" ? body.ownerSecretHash : undefined,
      secretSalt: typeof body?.secretSalt === "string" ? body.secretSalt : undefined,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to submit live challenge";
    const status = message.includes("not found")
      ? 404
      : message.includes("expired") || message.includes("liveness") || message.includes("match")
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
