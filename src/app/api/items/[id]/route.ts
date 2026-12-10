import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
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
  const canDelete = user.role === "admin" || existing.senderUserId === user.id;
  if (!canDelete) {
    return NextResponse.json(
      { error: "Only the sender or an admin can delete this item." },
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
