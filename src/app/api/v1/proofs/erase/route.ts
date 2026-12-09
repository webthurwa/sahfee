import { NextRequest, NextResponse } from "next/server";
import { eraseUserData } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/erase
 * Authenticated cascading erasure of all owned proofs, hosted images, pHash index chunks,
 * pending transfer claims, active challenges, agent invites, and optional E2EE vault.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems
      .filter(
        (i: unknown): i is { proofId: string; ownerSecret: string } =>
          Boolean(i) &&
          typeof (i as { proofId?: unknown }).proofId === "string" &&
          typeof (i as { ownerSecret?: unknown }).ownerSecret === "string"
      )
      .slice(0, 200);

    const result = await eraseUserData({
      items,
      vaultId: typeof body?.vaultId === "string" ? body.vaultId : undefined,
      vaultAuthToken:
        typeof body?.vaultAuthToken === "string" ? body.vaultAuthToken : undefined,
      anonymizeTransferredLabels: body?.anonymizeTransferredLabels !== false,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to erase user data";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
