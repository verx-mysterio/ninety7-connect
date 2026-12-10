import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import type { SessionContext } from "@/lib/types";
import { sha256 } from "@/lib/crypto";

export const DEVICE_COOKIE_NAME = "n97_device_token";
const TEN_YEARS_SECONDS = 60 * 60 * 24 * 365 * 10;

const lastTouchMap = new Map<string, number>();

export async function extractRawToken(req?: Request): Promise<string | null> {
  if (req) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return bearer;
    }
  } else {
    const hdrs = await headers();
    const authHeader = hdrs.get("authorization");
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return bearer;
    }
  }

  const cookieStore = await cookies();
  return cookieStore.get(DEVICE_COOKIE_NAME)?.value || null;
}

export async function resolveSession(req?: Request): Promise<{
  session: SessionContext | null;
  revoked: boolean;
}> {
  const rawToken = await extractRawToken(req);
  if (!rawToken) {
    return { session: null, revoked: false };
  }

  const store = getStore();
  const res = await store.getSessionByTokenHash(sha256(rawToken));
  if (!res) {
    return { session: null, revoked: false };
  }
  if ("revoked" in res) {
    return { session: null, revoked: true };
  }

  const now = Date.now();
  const prev = lastTouchMap.get(res.device.id) || 0;
  if (now - prev > 60_000) {
    lastTouchMap.set(res.device.id, now);
    store.touchDeviceSeen(res.device.id).catch(() => {});
  }

  return { session: res, revoked: false };
}

export function applyDeviceCookie(
  response: NextResponse,
  rawToken: string,
  req?: Request
): NextResponse {
  const proto = req?.headers.get("x-forwarded-proto") || "";
  const isHttps = proto === "https" || (req?.url.startsWith("https://") ?? false);

  response.cookies.set(DEVICE_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: TEN_YEARS_SECONDS,
    secure: isHttps,
  });
  return response;
}

export function clearDeviceCookie(response: NextResponse): NextResponse {
  response.cookies.set(DEVICE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
