import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { normalizePermissions, type PermissionKey } from "@/lib/permissions";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";
import type { Role } from "@/lib/types";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "manage_roles");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = (await req.json()) as {
    name?: string;
    description?: string;
    baseRole?: Role;
    permissions?: PermissionKey[];
  };

  const store = getStore();
  const updated = await store.updateRole(id, {
    name: body.name,
    description: body.description,
    baseRole: body.baseRole,
    permissions: body.permissions !== undefined ? normalizePermissions(body.permissions) : undefined,
  });

  if (!updated) {
    return NextResponse.json({ error: "Role not found." }, { status: 404 });
  }

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ role: updated });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "manage_roles");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const ok = await store.deleteRole(id);
  if (!ok) {
    return NextResponse.json(
      { error: "Built-in system roles cannot be deleted or role not found." },
      { status: 400 }
    );
  }

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ ok: true });
}
