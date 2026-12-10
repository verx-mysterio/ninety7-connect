import { NextResponse } from "next/server";
import { applyDeviceCookie } from "@/lib/auth/session";
import { getStore } from "@/lib/store";
import { detectPlatform } from "@/lib/utils";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      schoolName?: string;
      adminName?: string;
      adminTitle?: string;
      deviceLabel?: string;
    };

    const schoolName = (body.schoolName || "").trim();
    const adminName = (body.adminName || "").trim();
    if (!schoolName || !adminName) {
      return NextResponse.json(
        { error: "School name and admin name are required." },
        { status: 400 }
      );
    }

    const platform = detectPlatform(req.headers.get("user-agent") || "");
    const store = getStore();
    const result = await store.setupWorkspace({
      schoolName,
      adminName,
      adminTitle: (body.adminTitle || "School Admin").trim(),
      deviceLabel: (body.deviceLabel || `${platform} (Admin)`).trim(),
      platform,
    });

    await store.addAuditLog({
      actorUserId: result.user.id,
      actorName: result.user.name,
      action: "workspace:setup",
      targetLabel: result.workspace.schoolName,
      details: `Initialized school workspace with ${result.rooms.length} starter rooms`,
    });

    const res = NextResponse.json({
      workspace: result.workspace,
      user: result.user,
      device: result.device,
      rooms: result.rooms,
      rawToken: result.rawToken,
    });
    return applyDeviceCookie(res, result.rawToken, req);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to initialize workspace";
    const status = message.includes("already configured") ? 409 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
