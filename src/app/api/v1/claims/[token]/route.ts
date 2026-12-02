import { NextRequest, NextResponse } from "next/server";
import { getTransferClaim, redeemTransferClaim } from "@/lib/proof/service";

/**
 * GET /api/v1/claims/[token]
 * Inspects a single-use ownership transfer offer before buyer accepts.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const claim = await getTransferClaim(token);

  if (!claim) {
    return NextResponse.json(
      { error: "Transfer link is invalid, expired, or already claimed." },
      { status: 404 }
    );
  }

  return NextResponse.json({ claim }, { status: 200 });
}

/**
 * POST /api/v1/claims/[token]
 * Redeems a one-time transfer link, updating verified custody and issuing a fresh ownerSecret.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const body = await req.json().catch(() => ({}));
    const buyerLabel = typeof body?.buyerLabel === "string" ? body.buyerLabel : undefined;

    const result = await redeemTransferClaim({ token, buyerLabel });
    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to claim ownership";
    const status = message.includes("expired") || message.includes("invalid") ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
