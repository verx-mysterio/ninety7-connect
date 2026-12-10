import { NextResponse } from "next/server";
import { requirePermission, requireSession } from "@/lib/auth/guards";
import { normalizePermissions, type PermissionKey } from "@/lib/permissions";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { Role } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;
  const store = getStore();
  const roles = await store.listRoles();
  return NextResponse.json({ roles });
}

export async function POST(req: Request) {
  const auth = await requirePermission(req, "manage_roles");
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    name?: string;
    description?: string;
    baseRole?: Role;
    permissions?: PermissionKey[];
  };

  const name = (body.name || "").trim();
  if (!name) {
    return NextResponse.json({ error: "Role name is required." }, { status: 400 });
  }

  const baseRole: Role = body.baseRole === "admin" ? "admin" : "staff";
  const permissions = normalizePermissions(body.permissions);

  const store = getStore();
  const role = await store.createRole({
    name,
    description: (body.description || "").trim(),
    baseRole,
    permissions,
  });

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ role }, { status: 201 });
}
