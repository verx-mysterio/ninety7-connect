import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";
import type { Role } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requirePermission(req, "manage_invites");
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    label?: string;
    role?: Role;
    customRoleId?: string | null;
    roomIds?: string[];
    maxUses?: number | null;
    expiresInHours?: number | null;
  };

  const label = (body.label || "").trim() || "Staff Invite";
  let role: Role = body.role === "admin" ? "admin" : "staff";
  const customRoleId = body.customRoleId || null;

  const store = getStore();
  if (customRoleId) {
    const roles = await store.listRoles();
    const found = roles.find((r) => r.id === customRoleId);
    if (found) role = found.baseRole;
  }

  const roomIds = Array.isArray(body.roomIds) ? body.roomIds.map(String) : [];
  const maxUses =
    body.maxUses === null || body.maxUses === undefined
      ? null
      : Math.max(1, Math.floor(Number(body.maxUses)));
  const expiresInHours =
    body.expiresInHours === null || body.expiresInHours === undefined
      ? null
      : Math.max(1, Math.floor(Number(body.expiresInHours)));

  const invite = await store.createInvite({
    kind: "join_user",
    label,
    role,
    customRoleId,
    roomIds,
    maxUses,
    expiresInHours,
    createdBy: auth.session.user.id,
  });

  return NextResponse.json({ invite }, { status: 201 });
}
