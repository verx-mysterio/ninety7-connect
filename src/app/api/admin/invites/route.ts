import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";
import type { Role } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    label?: string;
    role?: Role;
    roomIds?: string[];
    maxUses?: number | null;
    expiresInHours?: number | null;
  };

  const label = (body.label || "").trim() || "Staff Invite";
  const role: Role = body.role === "admin" ? "admin" : "staff";
  const roomIds = Array.isArray(body.roomIds) ? body.roomIds.map(String) : [];
  const maxUses =
    body.maxUses === null || body.maxUses === undefined
      ? null
      : Math.max(1, Math.floor(Number(body.maxUses)));
  const expiresInHours =
    body.expiresInHours === null || body.expiresInHours === undefined
      ? null
      : Math.max(1, Math.floor(Number(body.expiresInHours)));

  const store = getStore();
  const invite = await store.createInvite({
    kind: "join_user",
    label,
    role,
    roomIds,
    maxUses,
    expiresInHours,
    createdBy: auth.session.user.id,
  });

  return NextResponse.json({ invite }, { status: 201 });
}
