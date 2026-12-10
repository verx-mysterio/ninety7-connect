import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { user } = auth.session;
  const store = getStore();
  const invite = await store.createInvite({
    kind: "link_device",
    label: `Pair device for ${user.name}`,
    role: user.role,
    targetUserId: user.id,
    roomIds: [],
    maxUses: 1,
    expiresInHours: 1,
    createdBy: user.id,
  });

  return NextResponse.json({ invite });
}
