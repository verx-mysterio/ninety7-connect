import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requirePermission(req, "create_rooms");
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    name?: string;
    description?: string;
    memberIds?: string[];
    autoExpireDays?: number | null;
    announcementOnly?: boolean;
    encrypted?: boolean;
  };

  const name = (body.name || "").trim();
  if (!name) {
    return NextResponse.json({ error: "Room name is required." }, { status: 400 });
  }

  const store = getStore();
  const room = await store.createRoom({
    name,
    description: (body.description || "").trim(),
    createdBy: auth.session.user.id,
    memberIds: Array.isArray(body.memberIds) ? body.memberIds.map(String) : [],
    autoExpireDays: body.autoExpireDays ?? null,
    announcementOnly: Boolean(body.announcementOnly),
    encrypted: Boolean(body.encrypted),
  });

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "room_created",
    targetLabel: `#${room.name}`,
    details: room.autoExpireDays ? `Auto-expire ${room.autoExpireDays}d` : "Permanent",
  });

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ room }, { status: 201 });
}
