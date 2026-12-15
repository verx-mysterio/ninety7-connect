import fs from "node:fs";
import fsp from "node:fs/promises";
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ itemId: string }> }
) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { itemId } = await context.params;
  const store = getStore();
  const item = await store.getItemById(itemId);
  if (!item || !item.storageKey) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  if (auth.session.user.role !== "admin") {
    const allowed = await store.canAccessScope(
      auth.session.user.id,
      auth.session.user.role,
      item.scopeType,
      item.scopeId
    );
    if (!allowed) {
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }
  }

  const { searchParams } = new URL(req.url);
  const forceDownload = searchParams.get("download") === "1";

  if (item.viewOnce && item.senderUserId !== auth.session.user.id) {
    const viewCheck = await store.markViewOnceOpened(item.id, auth.session.user.id);
    if (!viewCheck.openedNow) {
      return NextResponse.json(
        { error: "This View-Once confidential file has already been opened." },
        { status: 410 }
      );
    }
    publishRealtime({
      type: "item:burned",
      itemId: item.id,
      scopeType: item.scopeType,
      scopeId: item.scopeId,
      openedByUserId: auth.session.user.id,
    });
  }

  if (forceDownload && item.senderUserId !== auth.session.user.id) {
    await store.markItemDownloaded(item.id, auth.session.user.id);
  }

  const target = await store.getFileReadTarget(item.storageKey, item.fileName || "file");
  if (target.mode === "signed_url") {
    return NextResponse.redirect(target.url, {
      status: 302,
      headers: forceDownload
        ? { "Cache-Control": "no-store" }
        : { "Cache-Control": "private, max-age=1800" },
    });
  }

  let stat: fs.Stats;
  try {
    stat = await fsp.stat(target.filePath);
  } catch {
    return NextResponse.json({ error: "Stored file is missing." }, { status: 404 });
  }

  const fileName = item.fileName || "shared-file";
  const mimeType = item.mimeType || "application/octet-stream";
  const disposition = forceDownload ? "attachment" : "inline";
  const encodedName = encodeURIComponent(fileName);

  const rangeHeader = req.headers.get("range");
  if (rangeHeader) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${stat.size}` },
        });
      }
      const chunkSize = end - start + 1;
      const stream = fs.createReadStream(target.filePath, { start, end });
      const webStream = new ReadableStream({
        start(controller) {
          stream.on("data", (chunk) => controller.enqueue(chunk));
          stream.on("end", () => controller.close());
          stream.on("error", (err) => controller.error(err));
        },
        cancel() {
          stream.destroy();
        },
      });
      return new NextResponse(webStream, {
        status: 206,
        headers: {
          "Content-Type": mimeType,
          "Content-Length": String(chunkSize),
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Accept-Ranges": "bytes",
          "Content-Disposition": `${disposition}; filename*=UTF-8''${encodedName}`,
          "Cache-Control": "private, max-age=300",
        },
      });
    }
  }

  const stream = fs.createReadStream(target.filePath);
  const webStream = new ReadableStream({
    start(controller) {
      stream.on("data", (chunk) => controller.enqueue(chunk));
      stream.on("end", () => controller.close());
      stream.on("error", (err) => controller.error(err));
    },
    cancel() {
      stream.destroy();
    },
  });

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(stat.size),
      "Accept-Ranges": "bytes",
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
