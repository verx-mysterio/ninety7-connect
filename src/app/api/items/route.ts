import { NextResponse } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { sendPushForItem } from "@/lib/push";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { ItemType, ScopeType } from "@/lib/types";
import { classifyItemType } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const scopeType = (searchParams.get("scopeType") || "personal") as ScopeType;
  const scopeId = searchParams.get("scopeId") || auth.session.user.id;
  const itemType = (searchParams.get("itemType") || "all") as ItemType | "all";
  const query = searchParams.get("q") || "";
  const limit = Number(searchParams.get("limit") || "120");

  if (!["personal", "room", "dm"].includes(scopeType)) {
    return NextResponse.json({ error: "Invalid scopeType." }, { status: 400 });
  }

  const store = getStore();
  const allowed = await store.canAccessScope(
    auth.session.user.id,
    auth.session.user.role,
    scopeType,
    scopeId
  );
  if (!allowed) {
    return NextResponse.json({ error: "Access denied to this channel." }, { status: 403 });
  }

  const items = await store.listItems({
    scopeType,
    scopeId,
    itemType,
    query,
    limit: Number.isFinite(limit) ? limit : 120,
  });

  // Mark channel read & seen receipts for other users' items
  const otherItemIds = items
    .filter((i) => i.senderUserId !== auth.session.user.id)
    .map((i) => i.id);
  await Promise.all([
    store.markChannelRead(auth.session.user.id, scopeType, scopeId),
    otherItemIds.length > 0
      ? store.markItemsSeen(otherItemIds, auth.session.user.id)
      : Promise.resolve(),
  ]);

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    scopeType?: ScopeType;
    scopeId?: string;
    textContent?: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    storageKey?: string;
    replyToItemId?: string;
  };

  const scopeType = body.scopeType || "personal";
  const scopeId = body.scopeId || auth.session.user.id;

  if (!["personal", "room", "dm"].includes(scopeType)) {
    return NextResponse.json({ error: "Invalid scopeType." }, { status: 400 });
  }

  const store = getStore();
  const allowed = await store.canAccessScope(
    auth.session.user.id,
    auth.session.user.role,
    scopeType,
    scopeId
  );
  if (!allowed) {
    return NextResponse.json({ error: "Access denied to this channel." }, { status: 403 });
  }

  const textContent = body.textContent?.trim() || null;
  const fileName = body.fileName?.trim() || null;
  const storageKey = body.storageKey?.trim() || null;

  if (!textContent && !storageKey) {
    return NextResponse.json({ error: "Provide text or an uploaded file." }, { status: 400 });
  }

  if (scopeType === "dm" && !userHasPermission(auth.session, "direct_messages")) {
    return NextResponse.json(
      { error: "Your role does not permit sending Direct messages." },
      { status: 403 }
    );
  }
  if (storageKey && !userHasPermission(auth.session, "upload_files")) {
    return NextResponse.json(
      { error: "Your role does not permit uploading files." },
      { status: 403 }
    );
  }
  if (!storageKey && textContent && !userHasPermission(auth.session, "send_text")) {
    return NextResponse.json(
      { error: "Your role does not permit sending text messages." },
      { status: 403 }
    );
  }

  if (storageKey && !storageKey.startsWith(`${scopeType}/${scopeId}/`)) {
    return NextResponse.json({ error: "Invalid storage key for target channel." }, { status: 400 });
  }

  const itemType = classifyItemType(body.mimeType, fileName, Boolean(textContent));
  const item = await store.createItem({
    scopeType,
    scopeId,
    senderUserId: auth.session.user.id,
    senderDeviceId: auth.session.device.id,
    itemType,
    textContent,
    fileName,
    fileSize: body.fileSize ?? null,
    mimeType: body.mimeType || null,
    storageKey,
    replyToItemId: body.replyToItemId || null,
  });

  await store.markChannelRead(auth.session.user.id, scopeType, scopeId);
  publishRealtime({ type: "item:created", item });
  sendPushForItem(store, item).catch(() => {});

  return NextResponse.json({ item }, { status: 201 });
}
