import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";
import type { ScopeType } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requirePermission(req, "upload_files");
  if ("error" in auth) return auth.error;

  const formData = await req.formData();
  const file = formData.get("file");
  const storageKey = String(formData.get("storageKey") || "").trim();
  const scopeType = String(formData.get("scopeType") || "personal") as ScopeType;
  const scopeId = String(formData.get("scopeId") || auth.session.user.id).trim();

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "File is required." }, { status: 400 });
  }
  if (!storageKey || !storageKey.startsWith(`${scopeType}/${scopeId}/`)) {
    return NextResponse.json({ error: "Invalid storageKey." }, { status: 400 });
  }

  const maxMb = Number(process.env.MAX_UPLOAD_MB || "200");
  if (file.size > maxMb * 1024 * 1024) {
    return NextResponse.json({ error: `File exceeds ${maxMb} MB limit.` }, { status: 413 });
  }

  const store = getStore();
  const allowed = await store.canAccessScope(
    auth.session.user.id,
    auth.session.user.role,
    scopeType,
    scopeId
  );
  if (!allowed) {
    return NextResponse.json({ error: "Access denied to this channel." }, { status: 403 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  await store.writeFileBytes(storageKey, bytes, file.type || "application/octet-stream");

  return NextResponse.json({ ok: true, storageKey, size: file.size });
}
