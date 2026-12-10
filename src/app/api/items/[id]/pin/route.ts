import { NextResponse } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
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

  const canPin =
    item.scopeType === "personal" ||
    item.senderUserId === auth.session.user.id ||
    userHasPermission(auth.session, "delete_any_item") ||
    userHasPermission(auth.session, "create_rooms");
  if (!canPin) {
    return NextResponse.json({ error: "You cannot pin items in this room." }, { status: 403 });
  }

  const res = await store.toggleItemPin(id, auth.session.user.id);
  if (!res) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: res.pinnedAt ? "item:pin" : "item:unpin",
    targetLabel: item.fileName || item.textContent?.slice(0, 40) || "message",
    details: `${res.pinnedAt ? "Pinned" : "Unpinned"} item in ${item.scopeType}`,
  });

  publishRealtime({
    type: "item:pinned",
    itemId: id,
    scopeType: item.scopeType,
    scopeId: item.scopeId,
    pinnedAt: res.pinnedAt,
    pinnedBy: res.pinnedBy,
  });

  return NextResponse.json(res);
}
