import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const store = getStore();
  const { user, device, workspace } = auth.session;
  const [personalItems, rooms] = await Promise.all([
    store.listItems({ scopeType: "personal", scopeId: user.id, limit: 15 }),
    store.listRoomsForUser(user.id, user.role),
  ]);

  const roomItems = (
    await Promise.all(
      rooms.slice(0, 6).map((room) =>
        store.listItems({ scopeType: "room", scopeId: room.id, limit: 5 })
      )
    )
  ).flat();

  const merged = [...personalItems, ...roomItems]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 20);

  return NextResponse.json({
    workspace,
    user,
    device,
    rooms,
    latestItems: merged,
  });
}
