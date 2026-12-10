import fsp from "node:fs/promises";
import JSZip from "jszip";
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const body = (await req.json()) as { itemIds?: string[] };
  const itemIds = Array.isArray(body.itemIds) ? body.itemIds.map(String).slice(0, 40) : [];
  if (itemIds.length === 0) {
    return NextResponse.json({ error: "Select at least one file." }, { status: 400 });
  }

  const store = getStore();
  const zip = new JSZip();
  const usedNames = new Map<string, number>();
  let added = 0;

  for (const id of itemIds) {
    const item = await store.getItemById(id);
    if (!item || !item.storageKey) continue;
    const allowed = await store.canAccessScope(
      auth.session.user.id,
      auth.session.user.role,
      item.scopeType,
      item.scopeId
    );
    if (!allowed) continue;

    try {
      const target = await store.getFileReadTarget(item.storageKey, item.fileName || "file");
      let buffer: Buffer;
      if (target.mode === "local_path") {
        buffer = await fsp.readFile(target.filePath);
      } else {
        const res = await fetch(target.url);
        if (!res.ok) continue;
        buffer = Buffer.from(await res.arrayBuffer());
      }

      const rawName = item.fileName || `file-${item.id.slice(0, 6)}`;
      const count = usedNames.get(rawName) || 0;
      usedNames.set(rawName, count + 1);
      const uniqueName = count === 0 ? rawName : `${count}-${rawName}`;
      zip.file(uniqueName, buffer);
      added++;
      await store.markItemDownloaded(item.id, auth.session.user.id);
    } catch {
      // Skip missing files
    }
  }

  if (added === 0) {
    return NextResponse.json({ error: "No downloadable files found." }, { status: 404 });
  }

  const zipBytes = await zip.generateAsync({ type: "uint8array" });
  return new NextResponse(Buffer.from(zipBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="ninety7-files-${Date.now()}.zip"`,
    },
  });
}
