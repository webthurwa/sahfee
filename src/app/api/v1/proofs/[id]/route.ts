import { NextRequest, NextResponse } from "next/server";
import {
  deleteProofCascade,
  getProofBundleChildren,
  getPublicProofById,
  reportProofStolen,
} from "@/lib/proof/service";
import { verifySecretHash } from "@/lib/proof/signer";
import { getProofStorage } from "@/lib/storage";

/**
 * GET /api/v1/proofs/[id]
 * Returns the public-safe signed proof record (CORS-enabled for marketplace widgets).
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const proof = await getPublicProofById(id);

  if (!proof) {
    return NextResponse.json(
      { error: "Proof not found" },
      { status: 404, headers: { "Access-Control-Allow-Origin": "*" } }
    );
  }

  const children = await getProofBundleChildren(id);

  return NextResponse.json(
    { proof, children },
    {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    }
  );
}

/**
 * PATCH /api/v1/proofs/[id]
 * Allows the current verified owner (authenticated via ownerSecret) to report an item stolen.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { action, ownerSecret } = body;

    if (action !== "report_stolen") {
      return NextResponse.json(
        { error: "Unsupported action. Use action: 'report_stolen'." },
        { status: 400 }
      );
    }

    if (!ownerSecret || typeof ownerSecret !== "string") {
      return NextResponse.json(
        { error: "Missing 'ownerSecret'." },
        { status: 401 }
      );
    }

    const updated = await reportProofStolen({ proofId: id, ownerSecret });
    return NextResponse.json({ proof: updated }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update proof";
    const status = message.includes("Only the current") ? 403 : message.includes("not found") ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * DELETE /api/v1/proofs/[id]
 * Deletes a proof when authorized by the current owner's secret.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const ownerSecret = req.headers.get("x-sahfee-owner-secret") || "";
    const storage = getProofStorage();
    const existing = await storage.getProof(id);
    if (!existing) {
      return NextResponse.json({ error: "Proof not found" }, { status: 404 });
    }
    if (!ownerSecret || !verifySecretHash(ownerSecret, existing.ownerSecretHash)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }
    const counts = await deleteProofCascade(id);
    return NextResponse.json({ deleted: true, ...counts }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete proof";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
