import { NextResponse } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { sendPushForItem } from "@/lib/push";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { ScopeType } from "@/lib/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json()) as {
    targetScopeType?: ScopeType;
    targetScopeId?: string;
  };

  const targetScopeType = body.targetScopeType || "personal";
  const targetScopeId = body.targetScopeId || auth.session.user.id;
  if (!["personal", "room", "dm"].includes(targetScopeType)) {
    return NextResponse.json({ error: "Invalid target scope." }, { status: 400 });
  }

  const store = getStore();
  const original = await store.getItemById(id);
  if (!original) {
    return NextResponse.json({ error: "Source item not found." }, { status: 404 });
  }

  const [canReadSource, canWriteTarget] = await Promise.all([
    store.canAccessScope(
      auth.session.user.id,
      auth.session.user.role,
      original.scopeType,
      original.scopeId
    ),
    store.canAccessScope(
      auth.session.user.id,
      auth.session.user.role,
      targetScopeType,
      targetScopeId
    ),
  ]);

  if (!canReadSource || !canWriteTarget) {
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  }

  if (targetScopeType === "dm" && !userHasPermission(auth.session, "direct_messages")) {
    return NextResponse.json({ error: "Direct transfers disabled for your role." }, { status: 403 });
  }
  if (original.storageKey && !userHasPermission(auth.session, "upload_files")) {
    return NextResponse.json({ error: "File sharing disabled for your role." }, { status: 403 });
  }
  if (!original.storageKey && !userHasPermission(auth.session, "send_text")) {
    return NextResponse.json({ error: "Text sharing disabled for your role." }, { status: 403 });
  }

  const forwarded = await store.forwardItem({
    itemId: id,
    targetScopeType,
    targetScopeId,
    senderUserId: auth.session.user.id,
    senderDeviceId: auth.session.device.id,
  });

  if (!forwarded) {
    return NextResponse.json({ error: "Failed to forward item." }, { status: 500 });
  }

  publishRealtime({ type: "item:created", item: forwarded });
  sendPushForItem(store, forwarded).catch(() => {});

  return NextResponse.json({ item: forwarded }, { status: 201 });
}
