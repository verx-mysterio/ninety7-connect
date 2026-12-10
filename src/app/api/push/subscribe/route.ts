import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };

  const endpoint = (body.endpoint || "").trim();
  const p256dh = (body.keys?.p256dh || "").trim();
  const authKey = (body.keys?.auth || "").trim();
  if (!endpoint || !p256dh || !authKey) {
    return NextResponse.json({ error: "Invalid push subscription." }, { status: 400 });
  }

  const store = getStore();
  await store.savePushSubscription({
    userId: auth.session.user.id,
    deviceId: auth.session.device.id,
    endpoint,
    p256dh,
    auth: authKey,
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (body.endpoint) {
    const store = getStore();
    await store.deletePushSubscription(body.endpoint);
  }
  return NextResponse.json({ ok: true });
}
