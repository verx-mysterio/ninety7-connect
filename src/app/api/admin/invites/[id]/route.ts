import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "manage_invites");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const ok = await store.revokeInvite(id);
  if (!ok) {
    return NextResponse.json({ error: "Invite not found or already revoked." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
