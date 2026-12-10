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
  const body = (await req.json()) as { memberIds?: string[] };
  if (!Array.isArray(body.memberIds)) {
    return NextResponse.json({ error: "memberIds array is required." }, { status: 400 });
  }

  const store = getStore();
  await store.setRoomMembers(id, body.memberIds.map(String));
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

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ ok: true, deletedRoomId: id });
}
