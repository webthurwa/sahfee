import { NextRequest, NextResponse } from "next/server";
import { getProofStorage } from "@/lib/storage";

/**
 * GET /api/v1/proofs/[id]/image
 * Serves the real clean self-verifying JPEG/WebP/PNG binary image.
 * Enables authentic WhatsApp/Facebook Open Graph image previews and fast CDN caching.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const storage = getProofStorage();

  // Verify the proof record still exists and hosts an image so deleted or
  // hash-only proofs never serve orphaned binaries from Cloud Storage.
  const proof = await storage.getProof(id);
  if (!proof || proof.imageStored === false) {
    return NextResponse.json(
      { error: "Image not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const asset = await storage.getImage(id);

  if (!asset) {
    return NextResponse.json(
      { error: "Image not found" },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  return new NextResponse(new Uint8Array(asset.buffer), {
    status: 200,
    headers: {
      "Content-Type": asset.mimeType,
      "Content-Length": asset.buffer.byteLength.toString(),
      "Cache-Control": "public, max-age=300, must-revalidate",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
