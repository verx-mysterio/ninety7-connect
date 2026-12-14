import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json()) as { optionId?: string };
  const optionId = String(body.optionId || "").trim();
  if (!optionId) {
    return NextResponse.json({ error: "optionId is required." }, { status: 400 });
  }

  const store = getStore();
  const item = await store.getItemById(id);
  if (!item || !item.poll) {
    return NextResponse.json({ error: "Poll not found." }, { status: 404 });
  }

  if (!item.poll.options.some((o) => o.id === optionId)) {
    return NextResponse.json({ error: "Invalid poll option." }, { status: 400 });
  }

  const allowed = await store.canAccessScope(
    auth.session.user.id,
    auth.session.user.role,
    item.scopeType,
    item.scopeId
  );
  if (!allowed) {
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  }

  const poll = await store.votePoll(id, auth.session.user.id, optionId);
  if (!poll) {
    return NextResponse.json({ error: "Failed to record vote." }, { status: 500 });
  }

  publishRealtime({
    type: "item:voted",
    itemId: id,
    scopeType: item.scopeType,
    scopeId: item.scopeId,
    poll,
  });

  return NextResponse.json({ poll });
}
