import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { sendPushForItem } from "@/lib/push";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function GET(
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

  const pending = await store.listPendingReaders(id);
  return NextResponse.json({ pending });
}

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

  if (item.senderUserId !== auth.session.user.id && auth.session.user.role !== "admin") {
    return NextResponse.json(
      { error: "Only the sender or an admin can nudge pending readers." },
      { status: 403 }
    );
  }

  const pending = await store.listPendingReaders(id);
  if (pending.length === 0) {
    return NextResponse.json({ ok: true, notifiedCount: 0, pendingNames: [] });
  }

  const preview =
    item.fileName || item.textContent?.slice(0, 80) || "Important notice awaiting your read";

  publishRealtime({
    type: "nudge:ping",
    itemId: item.id,
    scopeType: item.scopeType,
    scopeId: item.scopeId,
    fromUserName: auth.session.user.name,
    targetUserIds: pending.map((p) => p.userId),
    preview,
  });

  sendPushForItem(store, {
    ...item,
    senderName: `Reminder from ${auth.session.user.name}`,
    textContent: `Please review: ${preview}`,
  }).catch(() => {});

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "reader_nudge",
    targetLabel: preview.slice(0, 40),
    details: `Nudged ${pending.length} pending staff`,
  });

  return NextResponse.json({
    ok: true,
    notifiedCount: pending.length,
    pendingNames: pending.map((p) => p.name),
  });
}
