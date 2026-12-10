import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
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
  if (id === auth.session.user.id) {
    return NextResponse.json(
      { error: "You cannot change your own role while signed in." },
      { status: 400 }
    );
  }

  const body = (await req.json()) as {
    role?: Role;
    customRoleId?: string | null;
  };

  const store = getStore();
  const updated = await store.setUserRole(id, {
    role: body.role === "admin" ? "admin" : "staff",
    customRoleId: body.customRoleId ?? null,
  });

  if (!updated) {
    return NextResponse.json({ error: "Staff member or role not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "role_changed",
    targetLabel: updated.name,
    details: `Assigned role: ${updated.roleName}`,
  });

  publishRealtime({ type: "workspace:updated" });
  return NextResponse.json({ user: updated });
}
