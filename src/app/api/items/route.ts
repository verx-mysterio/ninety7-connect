import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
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
  });

  publishRealtime({ type: "item:created", item });
  return NextResponse.json({ item }, { status: 201 });
}
