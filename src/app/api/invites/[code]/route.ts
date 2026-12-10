import { NextResponse } from "next/server";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const store = getStore();
  const preview = await store.getInvitePreview(code);
  if (!preview.valid) {
    return NextResponse.json(preview, { status: 404 });
  }
  return NextResponse.json(preview);
}
