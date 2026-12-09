import { NextResponse } from "next/server";
import { generateOpaqueToken } from "@/lib/proof/signer";

/**
 * POST /api/v1/vaults/challenge
 * Issues a cryptographically random WebAuthn challenge + PRF salt for anonymous Passkey sync
 * on Web and Sahfee-Android (Credential Manager).
 */
export async function POST() {
  return NextResponse.json(
    {
      challenge: generateOpaqueToken(32),
      prfSalt: generateOpaqueToken(32),
      issuedAt: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
