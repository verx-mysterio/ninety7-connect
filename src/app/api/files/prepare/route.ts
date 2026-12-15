import { NextResponse } from "next/server";
import { requirePermission, userHasPermission } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";
import type { ScopeType } from "@/lib/types";

export async function POST(req: Request) {
  const auth = await requirePermission(req, "upload_files");
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as {
    scopeType?: ScopeType;
    scopeId?: string;
    fileName?: string;
    fileSize?: number;
    mimeType?: string;
    fileHash?: string;
  };

  const scopeType = body.scopeType || "personal";
  const scopeId = body.scopeId || auth.session.user.id;
  const fileName = (body.fileName || "").trim();
  const fileSize = Number(body.fileSize || 0);
  const mimeType = body.mimeType || "application/octet-stream";
  const fileHash = typeof body.fileHash === "string" ? body.fileHash.trim().toLowerCase() : "";

  if (!fileName) {
    return NextResponse.json({ error: "fileName is required." }, { status: 400 });
  }

  const maxMb = Number(process.env.MAX_UPLOAD_MB || "200");
  if (fileSize > maxMb * 1024 * 1024) {
    return NextResponse.json(
      { error: `File exceeds the ${maxMb} MB limit.` },
      { status: 413 }
    );
  }

  if (scopeType === "dm" && !userHasPermission(auth.session, "direct_messages")) {
    return NextResponse.json({ error: "Direct transfers disabled for your role." }, { status: 403 });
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

  if (/^[a-f0-9]{64}$/.test(fileHash)) {
    const existingStorageKey = await store.findStorageKeyByHash(fileHash);
    if (existingStorageKey) {
      return NextResponse.json({
        mode: "deduplicated",
        storageKey: existingStorageKey,
      });
    }
  }

  const target = await store.createUploadTarget({
    fileName,
    mimeType,
    scopeType,
    scopeId,
  });

  return NextResponse.json(target);
}
