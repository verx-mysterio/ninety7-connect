import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

const ALLOWED_REACTIONS = new Set(["super_fire", "thumbs_up", "heart", "clap"]);

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { reaction?: string };
  const reaction = ALLOWED_REACTIONS.has(body.reaction || "")
    ? body.reaction!
    : "super_fire";

  const store = getStore();
  const item = await store.getItemById(id);
  if (!item) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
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

  const reactions = await store.toggleReaction({
    itemId: id,
    userId: auth.session.user.id,
    reaction,
  });

  publishRealtime({
    type: "item:reacted",
    itemId: id,
    scopeType: item.scopeType,
    scopeId: item.scopeId,
    reactions,
  });

  return NextResponse.json({ reactions });
}
