import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requirePermission(req, "create_rooms");
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    name?: string;
    description?: string;
    memberIds?: string[];
  };

  const name = (body.name || "").trim();
  if (!name) {
    return NextResponse.json({ error: "Room name is required." }, { status: 400 });
  }

  const store = getStore();
  const room = await store.createRoom({
    name,
    description: (body.description || "").trim(),
    createdBy: auth.session.user.id,
    memberIds: Array.isArray(body.memberIds) ? body.memberIds.map(String) : [],
  });

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ room }, { status: 201 });
}
