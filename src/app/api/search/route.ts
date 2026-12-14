import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();
  if (!query) {
    return NextResponse.json({ items: [] });
  }

  const store = getStore();
  const items = await store.searchAllScopes({
    userId: auth.session.user.id,
    role: auth.session.user.role,
    query,
    limit: 40,
  });

  return NextResponse.json({ items });
}
