import { NextRequest, NextResponse } from "next/server";
import { counterLiveChallenge } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/[id]/challenge/[challengeId]/counter
 * Lets the original proof holder prove live physical possession within the 24h dispute window.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; challengeId: string }> }
) {
  try {
    const { id, challengeId } = await params;
    const body = await req.json();
    const headerSecret = req.headers.get("x-sahfee-owner-secret") || "";
    const ownerSecret =
      headerSecret || (typeof body?.ownerSecret === "string" ? body.ownerSecret : "");

    if (!ownerSecret) {
      return NextResponse.json({ error: "Missing ownerSecret." }, { status: 401 });
    }
    if (!body?.imageDataUrl || typeof body.imageDataUrl !== "string") {
      return NextResponse.json({ error: "Missing required live 'imageDataUrl'." }, { status: 400 });
    }

    const result = await counterLiveChallenge({
      proofId: id,
      challengeId,
      ownerSecret,
      imageDataUrl: body.imageDataUrl,
      pHashHex: typeof body?.pHashHex === "string" ? body.pHashHex : undefined,
      liveness: typeof body?.liveness === "object" ? body.liveness : undefined,
      visualDescriptor:
        typeof body?.visualDescriptor === "object" ? body.visualDescriptor : undefined,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to submit counter-challenge";
    const status = message.includes("Only the original")
      ? 403
      : message.includes("not found")
        ? 404
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
