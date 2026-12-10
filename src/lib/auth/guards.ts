import { NextResponse } from "next/server";
import { hasAnyAdminPermission, type PermissionKey } from "@/lib/permissions";
import type { SessionContext } from "@/lib/types";
import { clearDeviceCookie, resolveSession } from "./session";

export async function requireSession(
  req: Request
): Promise<{ session: SessionContext } | { error: NextResponse }> {
  const { session, revoked } = await resolveSession(req);
  if (!session) {
    const res = NextResponse.json(
      {
        error: revoked
          ? "This device's access has been revoked by an administrator."
          : "Authentication required.",
        revoked,
      },
      { status: 401 }
    );
    if (revoked) {
      clearDeviceCookie(res);
    }
    return { error: res };
  }
  return { session };
}

export function userHasPermission(session: SessionContext, perm: PermissionKey): boolean {
  return session.user.role === "admin" || session.user.permissions.includes(perm);
}

export async function requirePermission(
  req: Request,
  perm: PermissionKey
): Promise<{ session: SessionContext } | { error: NextResponse }> {
  const auth = await requireSession(req);
  if ("error" in auth) return auth;
  if (!userHasPermission(auth.session, perm)) {
    return {
      error: NextResponse.json(
        { error: `Missing required permission: ${perm}` },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export async function requireAdminConsole(
  req: Request
): Promise<{ session: SessionContext } | { error: NextResponse }> {
  const auth = await requireSession(req);
  if ("error" in auth) return auth;
  if (
    auth.session.user.role !== "admin" &&
    !hasAnyAdminPermission(auth.session.user.permissions)
  ) {
    return {
      error: NextResponse.json({ error: "Admin or coordinator access required." }, { status: 403 }),
    };
  }
  return auth;
}

export async function requireAdmin(
  req: Request
): Promise<{ session: SessionContext } | { error: NextResponse }> {
  const auth = await requireSession(req);
  if ("error" in auth) return auth;
  if (auth.session.user.role !== "admin") {
    return {
      error: NextResponse.json({ error: "Admin access required." }, { status: 403 }),
    };
  }
  return auth;
}
