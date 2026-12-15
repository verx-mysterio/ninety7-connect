import { NextResponse } from "next/server";
import { sha256 } from "@/lib/crypto";
import { expectedSharePassCookieValue, sharePassCookieName } from "@/lib/share-cookie";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { passcode?: string };
  const passcode = String(body.passcode || "").trim();

  if (!passcode) {
    return NextResponse.json({ error: "Enter the link passcode." }, { status: 400 });
  }

  const store = getStore();
  const data = await store.getShareLinkByToken(token);
  if (!data) {
    return NextResponse.json({ error: "Share link expired or invalid." }, { status: 404 });
  }

  if (!data.passcodeHash) {
    return NextResponse.json({ ok: true });
  }

  if (sha256(passcode) !== data.passcodeHash) {
    return NextResponse.json({ error: "Incorrect passcode. Try again." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(
    sharePassCookieName(token),
    expectedSharePassCookieValue(token, data.passcodeHash),
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24,
    }
  );
  return res;
}
