import { NextResponse } from "next/server";
import { clearDeviceCookie, resolveSession } from "@/lib/auth/session";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const { session } = await resolveSession(req);
  if (session) {
    const store = getStore();
    await store.revokeDevice(session.device.id);
    publishRealtime({
      type: "device:revoked",
      deviceId: session.device.id,
      userId: session.user.id,
    });
  }
  const res = NextResponse.json({ ok: true });
  return clearDeviceCookie(res);
}
