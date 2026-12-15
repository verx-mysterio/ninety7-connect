import { NextResponse } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

const EDIT_WINDOW_MS = 15 * 60 * 1000;

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { textContent?: string };
  const textContent = (body.textContent || "").trim();
  if (!textContent) {
    return NextResponse.json({ error: "Message text cannot be empty." }, { status: 400 });
  }

  const store = getStore();
  const existing = await store.getItemById(id);
  if (!existing) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const { user } = auth.session;
  if (existing.senderUserId !== user.id && user.role !== "admin") {
    return NextResponse.json({ error: "Only the sender can edit this message." }, { status: 403 });
  }
  if (existing.poll) {
    return NextResponse.json({ error: "Polls cannot be edited after posting." }, { status: 400 });
  }
  if (
    user.role !== "admin" &&
    Date.now() - new Date(existing.createdAt).getTime() > EDIT_WINDOW_MS
  ) {
    return NextResponse.json(
      { error: "Messages can only be edited within 15 minutes of sending." },
      { status: 403 }
    );
  }

  const updated = await store.editItemText({
    itemId: id,
    userId: user.id,
    textContent,
  });
  if (!updated) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  publishRealtime({
    type: "item:edited",
    itemId: updated.id,
    scopeType: updated.scopeType,
    scopeId: updated.scopeId,
    textContent: updated.textContent || textContent,
    editedAt: updated.editedAt || new Date().toISOString(),
  });
  return NextResponse.json({ item: updated });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode") || "everyone";
  const store = getStore();
  const existing = await store.getItemById(id);
  if (!existing) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const { user } = auth.session;

  if (mode === "me") {
    const allowed = await store.canAccessScope(
      user.id,
      user.role,
      existing.scopeType,
      existing.scopeId
    );
    if (!allowed) {
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }
    await store.hideItemForUser(id, user.id);
    return NextResponse.json({ ok: true, hiddenForMe: true });
  }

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
    const refs = await store.countStorageKeyRefs(deleted.storageKey);
    if (refs === 0) {
      await store.deleteStoredFile(deleted.storageKey);
    }
    await store.addAuditLog({
      actorUserId: user.id,
      actorName: user.name,
      action: "file_deleted",
      targetLabel: deleted.fileName || "Shared file",
      details: `Removed from ${existing.scopeType}`,
    });
  }

  publishRealtime({
    type: "item:deleted",
    itemId: id,
    scopeType: existing.scopeType,
    scopeId: existing.scopeId,
  });

  return NextResponse.json({ ok: true });
}
