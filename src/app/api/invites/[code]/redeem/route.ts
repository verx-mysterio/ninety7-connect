import { NextResponse } from "next/server";
import { applyDeviceCookie } from "@/lib/auth/session";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import { detectPlatform } from "@/lib/utils";

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = (await req.json()) as {
      name?: string;
      title?: string;
      deviceLabel?: string;
      platform?: string;
    };

    const platform = (body.platform || "").trim() || detectPlatform(req.headers.get("user-agent") || "");
    const store = getStore();
    const res = await store.redeemInvite({
      code,
      name: body.name,
      title: body.title,
      deviceLabel: body.deviceLabel || `${platform} Device`,
      platform,
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 400 });
    }

    await store.addAuditLog({
      actorUserId: res.user.id,
      actorName: res.user.name,
      action: "device_joined",
      targetLabel: res.device.label,
      details: `Joined via invite (${code}) on ${res.device.platform}`,
    });

    publishRealtime({ type: "workspace:updated" });

    const response = NextResponse.json({
      user: res.user,
      device: res.device,
      rawToken: res.rawToken,
    });
    return applyDeviceCookie(response, res.rawToken, req);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to join with invite";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
