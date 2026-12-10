import { NextRequest, NextResponse } from "next/server";
import { completeCaptureSession } from "@/lib/proof/service";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/v1/sessions/[id]/complete
 * Called by the Sahfee Android app after capturing the 1-shot Live Anchor photo
 * to verify physical possession and anchor the pending desktop gallery photos.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();

    if (!body?.anchor?.imageDataUrl) {
      return NextResponse.json(
        { error: "Missing required anchor.imageDataUrl." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const result = await completeCaptureSession(id, {
      anchor: body.anchor,
      ownerLabel: body.ownerLabel,
      ownerSecretHash: body.ownerSecretHash,
      secretSalt: body.secretSalt,
      privacyMode: body.privacyMode,
    });

    return NextResponse.json(result, {
      status: 201,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to complete capture session.";
    const status = message.includes("not found")
      ? 404
      : message.includes("expired") || message.includes("already been completed")
        ? 409
        : message.includes("Duplicate")
          ? 409
          : 400;
    return NextResponse.json({ error: message }, { status, headers: CORS_HEADERS });
  }
}
