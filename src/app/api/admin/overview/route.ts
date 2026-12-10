import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const store = getStore();
  const [staff, rooms, invites] = await Promise.all([
    store.listAllStaffWithDevices(),
    store.listAllRooms(),
    store.listInvites(),
  ]);

  return NextResponse.json({ staff, rooms, invites });
}
