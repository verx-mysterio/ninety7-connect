import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "create_rooms");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json()) as {
    memberIds?: string[];
    autoExpireDays?: number | null;
    announcementOnly?: boolean;
    encrypted?: boolean;
  };

  const store = getStore();
  if (Array.isArray(body.memberIds)) {
    await store.setRoomMembers(id, body.memberIds.map(String));
  }
  if (body.autoExpireDays !== undefined) {
    await store.setRoomAutoExpire(id, body.autoExpireDays);
  }
  if (body.announcementOnly !== undefined) {
    await store.setRoomAnnouncementOnly(id, Boolean(body.announcementOnly));
  }
  if (body.encrypted !== undefined) {
    await store.setRoomEncrypted(id, Boolean(body.encrypted));
  }

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "create_rooms");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const deleted = await store.deleteRoom(id);
  if (!deleted) {
    return NextResponse.json({ error: "Room not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "room_deleted",
    targetLabel: id,
    details: "Deleted room and all its messages/files",
  });

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ ok: true, deletedRoomId: id });
}
