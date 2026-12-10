import { NextResponse } from "next/server";
import { requireAdminConsole } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requireAdminConsole(req);
  if ("error" in auth) return auth.error;

  const store = getStore();
  const removedCount = await store.runAutoExpireCleanup();
  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "storage_cleanup",
    targetLabel: `${removedCount} expired item(s)`,
    details: "Manual auto-expiry cleanup run",
  });

  return NextResponse.json({ ok: true, removedCount });
}
