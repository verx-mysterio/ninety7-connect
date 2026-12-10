import { NextResponse } from "next/server";
import { requireSession, userHasPermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json()) as { label?: string };
  const store = getStore();
  const updated = await store.renameDevice(id, auth.session.user.id, body.label || "");
  if (!updated) {
    return NextResponse.json({ error: "Device not found or invalid label." }, { status: 404 });
  }
  return NextResponse.json({ device: updated });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const { user } = auth.session;

  if (!userHasPermission(auth.session, "manage_staff")) {
    const myDevices = await store.listMyDevices(user.id);
    if (!myDevices.some((d) => d.id === id)) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }
  }

  const res = await store.revokeDevice(id);
  if (!res) {
    return NextResponse.json({ error: "Device not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: user.id,
    actorName: user.name,
    action: "device_kicked",
    targetLabel: id,
    details: `Revoked device for user ${res.userId}`,
  });

  publishRealtime({ type: "device:revoked", deviceId: id, userId: res.userId });
  publishRealtime({ type: "workspace:updated" });

  return NextResponse.json({ ok: true, revokedDeviceId: id });
}
