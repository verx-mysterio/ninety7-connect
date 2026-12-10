import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const store = getStore();
    const workspace = await store.getWorkspace();
    const expiredRemoved = workspace ? await store.runAutoExpireCleanup() : 0;
    return NextResponse.json({
      ok: true,
      configured: Boolean(workspace),
      expiredRemoved,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Health check error";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
