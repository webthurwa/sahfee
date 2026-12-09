import { NextRequest, NextResponse } from "next/server";
import { attachAgentLivePhoto } from "@/lib/proof/service";

/**
 * POST /api/v1/agents/[token]/photos
 * Lets an active authorized agent attach their own live camera photo linked to the Master Proof.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const body = await req.json();

    if (!body?.imageDataUrl || typeof body.imageDataUrl !== "string") {
      return NextResponse.json(
        { error: "Missing required 'imageDataUrl' live photo." },
        { status: 400 }
      );
    }

    const result = await attachAgentLivePhoto({
      token,
      imageDataUrl: body.imageDataUrl,
      pHashHex: typeof body?.pHashHex === "string" ? body.pHashHex : undefined,
      liveness: typeof body?.liveness === "object" ? body.liveness : undefined,
      visualDescriptor:
        typeof body?.visualDescriptor === "object" ? body.visualDescriptor : undefined,
      caption: typeof body?.caption === "string" ? body.caption : undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to attach agent live photo";
    const status = message.includes("Duplicate")
      ? 409
      : message.includes("invalid") || message.includes("revoked")
        ? 404
        : message.includes("no longer active") || message.includes("only authorized")
          ? 403
          : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
