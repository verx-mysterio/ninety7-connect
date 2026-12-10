import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { sha256 } from "@/lib/crypto";
import { getStore } from "@/lib/store";

function hashPin(userId: string, pin: string): string {
  return sha256(`n97_pin:${userId}:${pin}`);
}

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    action?: "set" | "verify" | "remove";
    pin?: string;
    currentPin?: string;
  };

  const action = body.action || "verify";
  const store = getStore();
  const { user } = auth.session;

  if (action === "verify") {
    const pin = String(body.pin || "").trim();
    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json({ ok: false, error: "Enter a 4-digit PIN." }, { status: 400 });
    }
    const valid = await store.verifyUserPin(user.id, hashPin(user.id, pin));
    if (!valid) {
      return NextResponse.json({ ok: false, error: "Incorrect 4-digit PIN." }, { status: 401 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "set") {
    const pin = String(body.pin || "").trim();
    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json({ error: "PIN must be exactly 4 digits." }, { status: 400 });
    }
    if (user.hasPin) {
      const currentPin = String(body.currentPin || "").trim();
      const valid = await store.verifyUserPin(user.id, hashPin(user.id, currentPin));
      if (!valid) {
        return NextResponse.json({ error: "Current PIN is incorrect." }, { status: 401 });
      }
    }
    await store.setUserPin(user.id, hashPin(user.id, pin));
    return NextResponse.json({ ok: true, hasPin: true });
  }

  if (action === "remove") {
    if (user.hasPin) {
      const currentPin = String(body.currentPin || "").trim();
      const valid = await store.verifyUserPin(user.id, hashPin(user.id, currentPin));
      if (!valid) {
        return NextResponse.json({ error: "Current PIN is incorrect." }, { status: 401 });
      }
    }
    await store.setUserPin(user.id, null);
    return NextResponse.json({ ok: true, hasPin: false });
  }

  return NextResponse.json({ error: "Invalid PIN action." }, { status: 400 });
}
