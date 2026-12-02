import { NextRequest, NextResponse } from "next/server";
import { createTransferClaim } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/[id]/transfer
 * Creates a single-use expiring transfer claim URL (works for both in-person QR scan & remote link).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { ownerSecret, ttlHours } = body;

    if (!ownerSecret || typeof ownerSecret !== "string") {
      return NextResponse.json(
        { error: "Missing 'ownerSecret' to authorize transfer." },
        { status: 401 }
      );
    }

    const result = await createTransferClaim({
      proofId: id,
      ownerSecret,
      ttlHours: typeof ttlHours === "number" ? ttlHours : undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create transfer link";
    const status = message.includes("Only the verified owner") ? 403 : message.includes("not found") ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
