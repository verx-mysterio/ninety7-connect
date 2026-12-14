import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { ScopeType } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json().catch(() => ({}))) as {
    scopeType?: ScopeType;
    scopeId?: string;
  };
  const scopeType = body.scopeType;
  const scopeId = body.scopeId;

  if (!scopeType || !scopeId || !["personal", "room", "dm"].includes(scopeType)) {
    return NextResponse.json({ error: "Invalid scope" }, { status: 400 });
  }

  const store = getStore();
  if (auth.session.user.role !== "admin") {
    const allowed = await store.canAccessScope(
      auth.session.user.id,
      auth.session.user.role,
      scopeType,
      scopeId
    );
    if (!allowed) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }
  }

  publishRealtime({
    type: "typing",
    userId: auth.session.user.id,
    userName: auth.session.user.name,
    scopeType,
    scopeId,
  });

  return NextResponse.json({ ok: true });
}
