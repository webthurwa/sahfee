import { NextRequest, NextResponse } from "next/server";
import {
  deleteEncryptedVault,
  getEncryptedVault,
  upsertEncryptedVault,
} from "@/lib/proof/service";

/**
 * GET /api/v1/vaults/[vaultId]
 * Retrieves the opaque client-encrypted passport vault ciphertext (zero server knowledge).
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ vaultId: string }> }
) {
  const { vaultId } = await params;
  const vault = await getEncryptedVault(vaultId);
  if (!vault) {
    return NextResponse.json({ error: "Encrypted vault not found." }, { status: 404 });
  }
  return NextResponse.json(
    { vault },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * PUT /api/v1/vaults/[vaultId]
 * Creates or updates an opaque AES-256-GCM encrypted vault authorized by vaultAuthToken.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ vaultId: string }> }
) {
  try {
    const { vaultId } = await params;
    const body = await req.json();
    const headerToken = req.headers.get("x-sahfee-vault-token") || "";
    const vaultAuthToken =
      headerToken || (typeof body?.vaultAuthToken === "string" ? body.vaultAuthToken : "");

    const vault = await upsertEncryptedVault({
      vaultId,
      vaultAuthToken,
      ciphertext: typeof body?.ciphertext === "string" ? body.ciphertext : "",
      iv: typeof body?.iv === "string" ? body.iv : "",
      passkeyCredentialId:
        typeof body?.passkeyCredentialId === "string" ? body.passkeyCredentialId : undefined,
      passkeyPrfSalt:
        typeof body?.passkeyPrfSalt === "string" ? body.passkeyPrfSalt : undefined,
      wrappedMasterKey:
        typeof body?.wrappedMasterKey === "string" ? body.wrappedMasterKey : undefined,
      wrappedMasterKeyIv:
        typeof body?.wrappedMasterKeyIv === "string" ? body.wrappedMasterKeyIv : undefined,
    });

    return NextResponse.json({ vault }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save encrypted vault";
    const status = message.includes("Unauthorized") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

/**
 * DELETE /api/v1/vaults/[vaultId]
 * Permanently deletes an encrypted vault blob.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ vaultId: string }> }
) {
  try {
    const { vaultId } = await params;
    const headerToken = req.headers.get("x-sahfee-vault-token") || "";
    const body = await req.json().catch(() => ({}));
    const vaultAuthToken =
      headerToken || (typeof body?.vaultAuthToken === "string" ? body.vaultAuthToken : "");

    if (!vaultAuthToken) {
      return NextResponse.json({ error: "Missing vaultAuthToken." }, { status: 401 });
    }

    const deleted = await deleteEncryptedVault({ vaultId, vaultAuthToken });
    return NextResponse.json({ deleted }, { status: 200 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete encrypted vault";
    const status = message.includes("Unauthorized") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
