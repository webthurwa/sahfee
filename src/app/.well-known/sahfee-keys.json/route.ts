import { NextResponse } from "next/server";
import { getPublicKeySet } from "@/lib/proof/signer";

/**
 * GET /.well-known/sahfee-keys.json
 *
 * Public Ed25519 JWKS endpoint allowing any marketplace, browser extension,
 * or SDK to verify Sahfee photo proof signatures offline.
 */
export async function GET() {
  const keySet = getPublicKeySet();

  return NextResponse.json(keySet, {
    status: 200,
    headers: {
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
