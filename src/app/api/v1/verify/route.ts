import { NextRequest, NextResponse } from "next/server";
import { verifyInput } from "@/lib/proof/service";

/**
 * POST /api/v1/verify
 * Verifies any uploaded marketplace photo (embedded Ed25519 signature + pHash lookup),
 * perceptual hash, proof URL, or proof ID.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { imageDataUrl, pHash, query, claimedSeller } = body;

    if (!imageDataUrl && !pHash && !query) {
      return NextResponse.json(
        { error: "Provide 'imageDataUrl', 'pHash', or 'query'." },
        { status: 400 }
      );
    }

    const result = await verifyInput({
      imageDataUrl: typeof imageDataUrl === "string" ? imageDataUrl : undefined,
      pHash: typeof pHash === "string" ? pHash : undefined,
      query: typeof query === "string" ? query : undefined,
      claimedSeller: typeof claimedSeller === "string" ? claimedSeller : undefined,
    });

    return NextResponse.json(result, {
      status: 200,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to verify input";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
