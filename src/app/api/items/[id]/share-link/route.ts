import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { sha256 } from "@/lib/crypto";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as {
    expiresInHours?: number;
    passcode?: string;
  };
  const expiresInHours = Math.min(Math.max(Number(body.expiresInHours || 24), 1), 24 * 30);
  const cleanPasscode = typeof body.passcode === "string" ? body.passcode.trim() : "";
  const passcodeHash = cleanPasscode ? sha256(cleanPasscode) : null;

  const store = getStore();
  const item = await store.getItemById(id);
  if (!item) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const allowed = await store.canAccessScope(
    auth.session.user.id,
    auth.session.user.role,
    item.scopeType,
    item.scopeId
  );
  if (!allowed) {
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  }

  const link = await store.createShareLink({
    itemId: id,
    createdBy: auth.session.user.id,
    expiresInHours,
    passcodeHash,
  });

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "share_link_created",
    targetLabel: item.fileName || item.textContent?.slice(0, 40) || "item",
    details: `Expires in ${expiresInHours}h${passcodeHash ? " · Passcode protected" : ""}`,
  });

  return NextResponse.json({ link });
}
