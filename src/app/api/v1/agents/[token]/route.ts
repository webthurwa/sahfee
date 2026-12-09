import { NextRequest, NextResponse } from "next/server";
import { getAgentPortalContext } from "@/lib/proof/service";

/**
 * GET /api/v1/agents/[token]
 * Returns Master Proof details, verified photos, and active status for an Authorized Agent link.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const ctx = await getAgentPortalContext(token);

  if (!ctx) {
    return NextResponse.json(
      { error: "Agent authorization link is invalid or has been revoked." },
      { status: 404 }
    );
  }

  return NextResponse.json(ctx, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
