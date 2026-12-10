import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "manage_staff");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (id === auth.session.user.id) {
    return NextResponse.json(
      { error: "You cannot remove your own admin account while signed in." },
      { status: 400 }
    );
  }

  const store = getStore();
  const targetUser = await store.getUserById(id);
  const revokedDeviceIds = await store.revokeUser(id);

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "staff_removed",
    targetLabel: targetUser?.name || id,
    details: `Kicked ${revokedDeviceIds.length} device(s)`,
  });

  for (const deviceId of revokedDeviceIds) {
    publishRealtime({ type: "device:revoked", deviceId, userId: id });
  }
  publishRealtime({ type: "user:revoked", userId: id });
  publishRealtime({ type: "workspace:updated" });

  return NextResponse.json({ ok: true, revokedDeviceIds });
}
