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
        createLiveAnchoredBatch: "POST /api/v1/proofs/batch",
        eraseUserData: "POST /api/v1/proofs/erase",
        listProofs: "GET /api/v1/proofs",
        getProof: "GET /api/v1/proofs/{id}",
        getProofImage: "GET /api/v1/proofs/{id}/image",
        reportStolen: "PATCH /api/v1/proofs/{id}",
        deleteProof: "DELETE /api/v1/proofs/{id}",
        createTransfer: "POST /api/v1/proofs/{id}/transfer",
        inspectClaim: "GET /api/v1/claims/{token}",
        redeemClaim: "POST /api/v1/claims/{token}",
        verifyPhoto: "POST /api/v1/verify",
        initiateChallenge: "POST /api/v1/proofs/{id}/challenge",
        submitChallenge: "POST /api/v1/proofs/{id}/challenge/{challengeId}/submit",
        counterChallenge: "POST /api/v1/proofs/{id}/challenge/{challengeId}/counter",
        authorizeAgent: "POST /api/v1/proofs/{id}/agents",
        revokeAgent: "DELETE /api/v1/proofs/{id}/agents/{agentId}",
        getAgentPortal: "GET /api/v1/agents/{token}",
        attachAgentPhoto: "POST /api/v1/agents/{token}/photos",
        vaultChallenge: "POST /api/v1/vaults/challenge",
        syncVault: "PUT /api/v1/vaults/{vaultId}",
        getVault: "GET /api/v1/vaults/{vaultId}",
        deleteVault: "DELETE /api/v1/vaults/{vaultId}",
        createCaptureSession: "POST /api/v1/sessions",
        getCaptureSession: "GET /api/v1/sessions/{id}",
        completeCaptureSession: "POST /api/v1/sessions/{id}/complete",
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
