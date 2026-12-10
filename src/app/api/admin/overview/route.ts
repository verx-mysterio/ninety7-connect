import { NextResponse } from "next/server";
import { requireAdminConsole } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAdminConsole(req);
  if ("error" in auth) return auth.error;

  const store = getStore();
  const [staff, rooms, invites, roles, largestFiles, auditLogs] = await Promise.all([
    store.listAllStaffWithDevices(),
    store.listAllRooms(),
    store.listInvites(),
    store.listRoles(),
    store.listLargestFiles(30),
    store.listAuditLogs(60),
  ]);

  return NextResponse.json({ staff, rooms, invites, roles, largestFiles, auditLogs });
}
