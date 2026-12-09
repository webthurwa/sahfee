import { NextRequest, NextResponse } from "next/server";
import { initiateLiveChallenge } from "@/lib/proof/service";

/**
 * POST /api/v1/proofs/[id]/challenge
 * Starts a 3-minute Live Challenge session (dispute or 24h owner counter-dispute).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const purpose =
      body?.purpose === "counter_dispute" ? "counter_dispute" : "dispute";

    const challenge = await initiateLiveChallenge({ proofId: id, purpose });
    return NextResponse.json({ challenge }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Could not start live challenge";
    const status = message.includes("not found") ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
