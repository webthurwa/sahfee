import { NextRequest, NextResponse } from "next/server";
import { getCaptureSessionById } from "@/lib/proof/service";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/v1/sessions/[id]
 * Polled by desktop web marketplaces (or fetched by the Sahfee Android app on QR scan)
 * to inspect pending desktop photos and detect when native mobile capture completes.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const session = await getCaptureSessionById(id);

  if (!session) {
    return NextResponse.json(
      { error: "Capture session not found or expired." },
      { status: 404, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json(
    { session },
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    }
  );
}
