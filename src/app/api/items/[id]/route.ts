import { NextResponse } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const existing = await store.getItemById(id);
  if (!existing) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const { user } = auth.session;
  const canDeleteAny = userHasPermission(auth.session, "delete_any_item");
  const canDeleteOwn =
    existing.senderUserId === user.id && userHasPermission(auth.session, "delete_own_items");
  if (!canDeleteAny && !canDeleteOwn) {
    return NextResponse.json(
      { error: "Your role does not permit deleting this item." },
      { status: 403 }
    );
  }

  const deleted = await store.deleteItem(id);
  if (deleted?.storageKey) {
    await store.deleteStoredFile(deleted.storageKey);
  }

  publishRealtime({
    type: "item:deleted",
    itemId: id,
    scopeType: existing.scopeType,
    scopeId: existing.scopeId,
  });

  return NextResponse.json({ ok: true });
}
