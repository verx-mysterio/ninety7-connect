import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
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

  const acks = await store.toggleItemAck(id, auth.session.user.id);
  if (!acks) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  publishRealtime({
    type: "item:acked",
    itemId: id,
    scopeType: item.scopeType,
    scopeId: item.scopeId,
    acks,
  });

  return NextResponse.json({ acks });
}
