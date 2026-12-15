import { NextResponse, after } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { sendPushForItem } from "@/lib/push";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { ActionFormType, ItemType, ScopeType } from "@/lib/types";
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
  const before = searchParams.get("before") || undefined;
  const since = searchParams.get("since") || undefined;
  const idsParam = searchParams.get("ids") || "";
  const idFilter = idsParam
    ? new Set(
        idsParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      )
    : null;
  const parsedLimit = Number(searchParams.get("limit") || "50");
  const pageSize = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 50, 1), 250);

  if (!["personal", "room", "dm"].includes(scopeType)) {
    return NextResponse.json({ error: "Invalid scopeType." }, { status: 400 });
  }

  const store = getStore();
  if (auth.session.user.role !== "admin") {
    const allowed = await store.canAccessScope(
      auth.session.user.id,
      auth.session.user.role,
      scopeType,
      scopeId
    );
    if (!allowed) {
      return NextResponse.json({ error: "Access denied to this channel." }, { status: 403 });
    }
  }

  const rawItems = await store.listItems({
    scopeType,
    scopeId,
    itemType,
    query,
    before,
    since,
    limit: idFilter ? 200 : pageSize + 1,
    requesterUserId: auth.session.user.id,
  });

  const scopedItems = idFilter ? rawItems.filter((item) => idFilter.has(item.id)) : rawItems;
  const hasMore = idFilter ? false : scopedItems.length > pageSize;
  const items = hasMore ? scopedItems.slice(0, pageSize) : scopedItems;

  // Run read/seen receipts asynchronously after sending the fast JSON response
  const unseenItemIds = items
    .filter(
      (i) =>
        i.senderUserId !== auth.session.user.id &&
        !i.receipts?.some((r) => r.userId === auth.session.user.id)
    )
    .map((i) => i.id);

  after(async () => {
    try {
      await Promise.all([
        !before
          ? store.markChannelRead(auth.session.user.id, scopeType, scopeId)
          : Promise.resolve(),
        unseenItemIds.length > 0
          ? store.markItemsSeen(unseenItemIds, auth.session.user.id)
          : Promise.resolve(),
      ]);
    } catch {
      // Non-critical receipt tracking must never affect read latency
    }
  });

  return NextResponse.json({ items, hasMore });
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
    fileHash?: string;
    replyToItemId?: string;
    allowAck?: boolean;
    pollQuestion?: string;
    pollOptions?: string[];
    scheduledFor?: string;
    taskAssigneeId?: string;
    taskDueAt?: string;
    extractedText?: string;
    viewOnce?: boolean;
    formType?: ActionFormType;
    formData?: Record<string, string>;
    isEncrypted?: boolean;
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

  if (scopeType === "room" && auth.session.user.role !== "admin") {
    const room = await store.getRoomById(scopeId);
    if (room?.announcementOnly) {
      return NextResponse.json(
        { error: "This room is in Admin Announcement-Only mode." },
        { status: 403 }
      );
    }
  }

  const textContent = body.textContent?.trim() || null;
  const fileName = body.fileName?.trim() || null;
  const storageKey = body.storageKey?.trim() || null;
  const pollQuestion = body.pollQuestion?.trim() || null;
  const pollOptions = Array.isArray(body.pollOptions)
    ? body.pollOptions.map((o) => String(o).trim()).filter(Boolean)
    : [];
  const formType =
    body.formType && ["leave", "repair", "gate_pass"].includes(body.formType)
      ? body.formType
      : null;

  if (!textContent && !storageKey && !(pollQuestion && pollOptions.length >= 2) && !formType) {
    return NextResponse.json({ error: "Provide text, a poll, a form, or an uploaded file." }, { status: 400 });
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

  if (storageKey && !storageKey.startsWith(`${scopeType}/${scopeId}/`) && !body.fileHash) {
    return NextResponse.json({ error: "Invalid storage key for target channel." }, { status: 400 });
  }

  let scheduledForIso: string | null = null;
  if (body.scheduledFor) {
    const parsed = new Date(body.scheduledFor);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now() + 5_000) {
      scheduledForIso = parsed.toISOString();
    }
  }

  const itemType = classifyItemType(body.mimeType, fileName, Boolean(textContent || pollQuestion));
  const item = await store.createItem({
    scopeType,
    scopeId,
    senderUserId: auth.session.user.id,
    senderDeviceId: auth.session.device.id,
    itemType,
    textContent: textContent || (pollQuestion ? `📊 ${pollQuestion}` : null),
    fileName,
    fileSize: body.fileSize ?? null,
    mimeType: body.mimeType || null,
    storageKey,
    fileHash: body.fileHash?.trim().toLowerCase() || null,
    replyToItemId: body.replyToItemId || null,
    allowAck: Boolean(body.allowAck),
    pollQuestion,
    pollOptions,
    scheduledFor: scheduledForIso,
    taskAssigneeId: body.taskAssigneeId || null,
    taskStatus: body.taskAssigneeId ? "pending" : null,
    taskDueAt: body.taskDueAt || null,
    extractedText: body.extractedText?.trim().slice(0, 8000) || null,
    viewOnce: Boolean(body.viewOnce),
    formType,
    formData:
      body.formData && typeof body.formData === "object"
        ? Object.fromEntries(
            Object.entries(body.formData)
              .slice(0, 12)
              .map(([k, v]) => [String(k).slice(0, 40), String(v).slice(0, 300)])
          )
        : null,
    isEncrypted: Boolean(body.isEncrypted),
  });

  await store.markChannelRead(auth.session.user.id, scopeType, scopeId);
  publishRealtime({ type: "item:created", item });
  if (!scheduledForIso) {
    sendPushForItem(store, item).catch(() => {});
  }

  return NextResponse.json({ item }, { status: 201 });
}
