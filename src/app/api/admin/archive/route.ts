import fsp from "node:fs/promises";
import JSZip from "jszip";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requirePermission(req, "create_rooms");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const roomId = searchParams.get("roomId") || "";
  const month = searchParams.get("month") || ""; // optional YYYY-MM

  const store = getStore();
  const rooms = roomId
    ? (await store.listAllRooms()).filter((r) => r.id === roomId)
    : await store.listAllRooms();

  if (rooms.length === 0) {
    return NextResponse.json({ error: "No matching rooms found." }, { status: 404 });
  }

  const zip = new JSZip();
  const usedPaths = new Set<string>();
  let totalFiles = 0;

  for (const room of rooms) {
    const folderName = room.name.replace(/[^a-zA-Z0-9._-]+/g, "_") || room.id;
    const items = await store.listRoomItemsForExport(room.id);
    const filtered = month
      ? items.filter((it) => it.createdAt.startsWith(month))
      : items;

    const lines: string[] = [
      `Room Archive: ${room.name}`,
      `Filter: ${month || "All dates"}`,
      `Exported: ${new Date().toISOString()}`,
      "--------------------------------------------------",
    ];

    for (const item of filtered) {
      lines.push(
        `[${item.createdAt}] ${item.senderName}: ${item.textContent || ""}${
          item.fileName ? ` [File: ${item.fileName}]` : ""
        }`
      );
      if (item.storageKey && !item.viewOnce) {
        try {
          const target = await store.getFileReadTarget(
            item.storageKey,
            item.fileName || "file"
          );
          let bytes: Uint8Array | null = null;
          if (target.mode === "local_path") {
            bytes = new Uint8Array(await fsp.readFile(target.filePath));
          } else {
            const upstream = await fetch(target.url);
            if (upstream.ok) bytes = new Uint8Array(await upstream.arrayBuffer());
          }
          if (bytes) {
            const sub =
              item.itemType === "image" || item.itemType === "video"
                ? "Photos_Videos"
                : item.itemType === "pdf"
                ? "PDFs"
                : "Docs";
            const safeFile = (item.fileName || `${item.id}.bin`).replace(/[/\\]/g, "_");
            let entryPath = `${folderName}/${sub}/${safeFile}`;
            let n = 1;
            while (usedPaths.has(entryPath)) {
              entryPath = `${folderName}/${sub}/${n++}-${safeFile}`;
            }
            usedPaths.add(entryPath);
            zip.file(entryPath, bytes);
            totalFiles++;
          }
        } catch {
          // Continue exporting rest of files
        }
      }
    }

    zip.file(`${folderName}/transcript.txt`, lines.join("\n"));
  }

  const bytes = await zip.generateAsync({ type: "uint8array" });
  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "term_archive_export",
    targetLabel: month || "Full Workspace",
    details: `Archived ${totalFiles} files across ${rooms.length} room(s)`,
  });

  const stamp = month || new Date().toISOString().slice(0, 10);
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="ninety7-archive-${stamp}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
