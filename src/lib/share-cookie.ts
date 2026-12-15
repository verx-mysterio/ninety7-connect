import { sha256 } from "@/lib/crypto";

export const SHARE_PASS_COOKIE_PREFIX = "n97_share_";

export function sharePassCookieName(token: string): string {
  return `${SHARE_PASS_COOKIE_PREFIX}${sha256(token).slice(0, 16)}`;
}

export function expectedSharePassCookieValue(token: string, passcodeHash: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SESSION_SECRET || "n97-share-salt";
  return sha256(`${token}:${passcodeHash}:${secret}`);
}

export function isShareCookieAuthorized(
  cookieHeader: string | null | undefined,
  token: string,
  passcodeHash: string | null
): boolean {
  if (!passcodeHash) return true;
  if (!cookieHeader) return false;
  const name = sharePassCookieName(token);
  const expected = expectedSharePassCookieValue(token, passcodeHash);
  const pairs = cookieHeader.split(";");
  for (const part of pairs) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === name && v === expected) return true;
  }
  return false;
}
