import { NextRequest, NextResponse } from "next/server";
import { createAuthorizedAgent } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/[id]/agents
 * Authorizes a broker/agent under a Master Proof so they can share the owner's verified photos
 * or attach their own live photos, with automatic closure when the item sells.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const headerSecret = req.headers.get("x-sahfee-owner-secret") || "";
    const ownerSecret =
      headerSecret || (typeof body?.ownerSecret === "string" ? body.ownerSecret : "");

    if (!ownerSecret) {
      return NextResponse.json({ error: "Missing ownerSecret." }, { status: 401 });
    }

    const result = await createAuthorizedAgent({
      proofId: id,
      ownerSecret,
      agentLabel: typeof body?.agentLabel === "string" ? body.agentLabel : "",
      ttlDays: typeof body?.ttlDays === "number" ? body.ttlDays : undefined,
      canAttachOwnPhotos: body?.canAttachOwnPhotos !== false,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to authorize agent";
    const status = message.includes("Only the verified owner")
      ? 403
      : message.includes("not found")
        ? 404
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
