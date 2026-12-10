import { NextResponse } from "next/server";
import { requireAdminConsole } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAdminConsole(req);
  if ("error" in auth) return auth.error;

  const store = getStore();
  const [staff, rooms, invites, roles] = await Promise.all([
    store.listAllStaffWithDevices(),
    store.listAllRooms(),
    store.listInvites(),
    store.listRoles(),
  ]);

  return NextResponse.json({ staff, rooms, invites, roles });
}
