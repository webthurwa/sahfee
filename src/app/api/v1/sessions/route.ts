import { NextRequest, NextResponse } from "next/server";
import { createCaptureSession } from "@/lib/proof/service";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/v1/sessions
 * Starts a short-lived Cross-Device QR Handoff session for desktop web uploads.
 * Stores only one-way visual fingerprints (pHash + descriptor)—zero raw photos.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await createCaptureSession({
      itemTitle: body.itemTitle,
      ownerLabel: body.ownerLabel,
      marketplaceName: body.marketplaceName,
      ttlMinutes: body.ttlMinutes,
      pendingPhotos: Array.isArray(body.pendingPhotos) ? body.pendingPhotos : [],
    });

    return NextResponse.json(result, {
      status: 201,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Could not create capture session.";
    return NextResponse.json({ error: message }, { status: 400, headers: CORS_HEADERS });
  }
}
