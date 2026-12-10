import { NextResponse } from "next/server";
import { clearDeviceCookie, resolveSession } from "./session";
import type { SessionContext } from "@/lib/types";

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
