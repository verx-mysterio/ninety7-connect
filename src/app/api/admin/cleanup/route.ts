import { NextResponse } from "next/server";
import { requireAdminConsole } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requireAdminConsole(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => ({}))) as {
    action?: "auto_expire" | "prune_old";
    olderThanDays?: number;
    roomId?: string | null;
  };

  const store = getStore();
  if (body.action === "prune_old") {
    const olderThanDays = Math.min(Math.max(Number(body.olderThanDays || 60), 1), 3650);
    const result = await store.pruneOldItems({
      olderThanDays,
      roomId: body.roomId || null,
    });
    await store.addAuditLog({
      actorUserId: auth.session.user.id,
      actorName: auth.session.user.name,
      action: "storage_prune",
      targetLabel: `${result.deletedCount} item(s) older than ${olderThanDays}d`,
      details: "Smart archive storage cleanup (pinned & starred kept)",
    });
    return NextResponse.json({
      ok: true,
      removedCount: result.deletedCount,
      freedBytes: result.freedBytes,
    });
  }

  const removedCount = await store.runAutoExpireCleanup();
  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "storage_cleanup",
    targetLabel: `${removedCount} expired item(s)`,
    details: "Manual auto-expiry cleanup run",
  });

  return NextResponse.json({ ok: true, removedCount, freedBytes: 0 });
}
