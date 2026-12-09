import { NextRequest, NextResponse } from "next/server";
import {
  cancelTransferClaim,
  getTransferClaim,
  redeemTransferClaim,
} from "@/lib/proof/service";

/**
 * GET /api/v1/claims/[token]
 * Inspects a single-use ownership transfer offer before buyer/courier confirms.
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
 * Redeems a one-time transfer link (in-person QR, 6-digit courier PIN, or marketplace delivery webhook),
 * updating verified ownership and issuing a fresh ownerSecret.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const body = await req.json().catch(() => ({}));
    const buyerLabel = typeof body?.buyerLabel === "string" ? body.buyerLabel : undefined;
    const deliveryPin = typeof body?.deliveryPin === "string" ? body.deliveryPin : undefined;
    const newOwnerSecretHash =
      typeof body?.newOwnerSecretHash === "string" ? body.newOwnerSecretHash : undefined;
    const secretSalt = typeof body?.secretSalt === "string" ? body.secretSalt : undefined;

    const result = await redeemTransferClaim({
      token,
      buyerLabel,
      deliveryPin,
      newOwnerSecretHash,
      secretSalt,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to claim ownership";
    const status = message.includes("PIN")
      ? 403
      : message.includes("expired") || message.includes("invalid")
        ? 404
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * DELETE /api/v1/claims/[token]
 * Cancels an undelivered / returned in_transit transfer and unlocks the proof back to verified.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const headerSecret = req.headers.get("x-sahfee-owner-secret") || "";
    const body = await req.json().catch(() => ({}));
    const ownerSecret =
      headerSecret || (typeof body?.ownerSecret === "string" ? body.ownerSecret : "");

    if (!ownerSecret) {
      return NextResponse.json(
        { error: "Missing ownerSecret to cancel pending transfer." },
        { status: 401 }
      );
    }

    const result = await cancelTransferClaim({ token, ownerSecret });
    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to cancel transfer";
    const status = message.includes("Only the current")
      ? 403
      : message.includes("not found")
        ? 404
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
