import fsp from "node:fs/promises";
import JSZip from "jszip";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { getStore } from "@/lib/store";
import { formatBytes } from "@/lib/utils";

export const dynamic = "force-dynamic";

function escHtml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(val: string): string {
  return `"${val.replace(/"/g, '""')}"`;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission(req, "create_rooms");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const room = await store.getRoomById(id);
  if (!room) {
    return NextResponse.json({ error: "Room not found." }, { status: 404 });
  }

  const items = await store.listRoomItemsForExport(id);
  const zip = new JSZip();
  const filesFolder = zip.folder("files");
  const usedNames = new Map<string, number>();

  const csvRows = [
    ["Timestamp", "Sender", "Role", "Type", "Text", "File Name", "Size", "Pinned"].join(","),
  ];
  const htmlItems: string[] = [];

  for (const item of items) {
    let savedRelPath = "";
    if (item.storageKey && filesFolder) {
      try {
        const target = await store.getFileReadTarget(
          item.storageKey,
          item.fileName || "attachment"
        );
        let bytes: Uint8Array | null = null;
        if (target.mode === "local_path") {
          bytes = new Uint8Array(await fsp.readFile(target.filePath));
        } else {
          const upstream = await fetch(target.url);
          if (upstream.ok) {
            bytes = new Uint8Array(await upstream.arrayBuffer());
          }
        }
        if (bytes) {
          const base = item.fileName || `${item.id}.bin`;
          const count = usedNames.get(base) || 0;
          usedNames.set(base, count + 1);
          const uniqueName = count === 0 ? base : `${count}-${base}`;
          filesFolder.file(uniqueName, bytes);
          savedRelPath = `files/${uniqueName}`;
        }
      } catch {
        // Continue archiving remaining messages/files
      }
    }

    csvRows.push(
      [
        csvCell(item.createdAt),
        csvCell(item.senderName),
        csvCell(item.senderRoleName),
        csvCell(item.itemType),
        csvCell(item.textContent || ""),
        csvCell(item.fileName || ""),
        csvCell(item.fileSize ? String(item.fileSize) : ""),
        csvCell(item.pinnedAt ? "Yes" : "No"),
      ].join(",")
    );

    htmlItems.push(`
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;margin-bottom:10px;">
        <div style="font-size:12px;color:#64748b;margin-bottom:4px;">
          <strong style="color:#0f172a;">${escHtml(item.senderName)}</strong> (${escHtml(
            item.senderRoleName
          )}) · ${escHtml(new Date(item.createdAt).toLocaleString())}${
            item.pinnedAt ? " · 📌 Pinned" : ""
          }
        </div>
        ${
          item.textContent
            ? `<div style="white-space:pre-wrap;font-size:14px;color:#1e293b;">${escHtml(
                item.textContent
              )}</div>`
            : ""
        }
        ${
          item.fileName
            ? `<div style="margin-top:6px;font-size:12px;">📎 ${
                savedRelPath
                  ? `<a href="${escHtml(savedRelPath)}">${escHtml(item.fileName)}</a>`
                  : escHtml(item.fileName)
              } (${escHtml(formatBytes(item.fileSize))})</div>`
            : ""
        }
      </div>
    `);
  }

  zip.file("messages.csv", csvRows.join("\r\n"));
  zip.file(
    "chat-history.html",
    `<!doctype html><html><head><meta charset="utf-8"><title>#${escHtml(
      room.name
    )} Archive</title></head><body style="font-family:system-ui,sans-serif;background:#f8fafc;max-width:860px;margin:24px auto;padding:0 16px;">
      <h1>#${escHtml(room.name)} — Term Archive</h1>
      <p style="color:#475569;font-size:13px;">Exported ${escHtml(
        new Date().toLocaleString()
      )} · ${items.length} message(s)</p>
      ${htmlItems.join("\n")}
    </body></html>`
  );

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "room_exported",
    targetLabel: `#${room.name}`,
    details: `Exported ${items.length} items to archive ZIP`,
  });

  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="ninety7-${room.slug}-archive.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
