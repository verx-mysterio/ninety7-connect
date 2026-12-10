import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json()) as { memberIds?: string[] };
  if (!Array.isArray(body.memberIds)) {
    return NextResponse.json({ error: "memberIds array is required." }, { status: 400 });
  }

  const store = getStore();
  await store.setRoomMembers(id, body.memberIds.map(String));
  publishRealtime({ type: "workspace:updated" });

  return NextResponse.json({ ok: true });
}
