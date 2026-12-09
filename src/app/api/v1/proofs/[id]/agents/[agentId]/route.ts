import { NextRequest, NextResponse } from "next/server";
import { revokeAuthorizedAgent } from "@/lib/proof/service";

/**
 * DELETE /api/v1/proofs/[id]/agents/[agentId]
 * Revokes an authorized agent immediately and closes all child proofs they attached.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; agentId: string }> }
) {
  try {
    const { id, agentId } = await params;
    const headerSecret = req.headers.get("x-sahfee-owner-secret") || "";
    const body = await req.json().catch(() => ({}));
    const ownerSecret =
      headerSecret || (typeof body?.ownerSecret === "string" ? body.ownerSecret : "");

    if (!ownerSecret) {
      return NextResponse.json({ error: "Missing ownerSecret." }, { status: 401 });
    }

    const result = await revokeAuthorizedAgent({
      proofId: id,
      ownerSecret,
      agentId,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to revoke authorized agent";
    const status = message.includes("Only the verified owner")
      ? 403
      : message.includes("not found")
        ? 404
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
