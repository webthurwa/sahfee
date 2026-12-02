import { NextResponse } from "next/server";
import { getIssuerOrigin } from "@/lib/proof/signer";
import { getProofStorage } from "@/lib/storage";

/**
 * GET /api/v1
 * Machine-readable discovery index for marketplaces, SDKs, and AI coding agents.
 */
export async function GET() {
  const origin = getIssuerOrigin();
  const storage = getProofStorage();

  return NextResponse.json(
    {
      name: "Sahfee Verification API",
      version: "1.0.0",
      protocol: "SAHFEE:v1",
      algorithm: "Ed25519",
      storageDriver: storage.driverName,
      publicKeysUrl: `${origin}/.well-known/sahfee-keys.json`,
      embedScriptUrl: `${origin}/embed.js`,
      endpoints: {
        createProof: "POST /api/v1/proofs",
        listProofs: "GET /api/v1/proofs",
        getProof: "GET /api/v1/proofs/{id}",
        getProofImage: "GET /api/v1/proofs/{id}/image",
        reportStolen: "PATCH /api/v1/proofs/{id}",
        createTransfer: "POST /api/v1/proofs/{id}/transfer",
        inspectClaim: "GET /api/v1/claims/{token}",
        redeemClaim: "POST /api/v1/claims/{token}",
        verifyPhoto: "POST /api/v1/verify",
      },
    },
    {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300",
      },
    }
  );
}
