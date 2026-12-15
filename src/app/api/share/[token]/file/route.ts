import fs from "node:fs";
import fsp from "node:fs/promises";
import { NextResponse } from "next/server";
import { isShareCookieAuthorized } from "@/lib/share-cookie";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const store = getStore();
  const data = await store.getShareLinkByToken(token);
  if (!data || !data.item.storageKey) {
    return NextResponse.json({ error: "Shared file expired or not found." }, { status: 404 });
  }

  if (!isShareCookieAuthorized(req.headers.get("cookie"), token, data.passcodeHash || null)) {
    return NextResponse.json({ error: "Passcode required." }, { status: 401 });
  }

  const target = await store.getFileReadTarget(
    data.item.storageKey,
    data.item.fileName || "shared-file"
  );
  if (target.mode === "signed_url") {
    return NextResponse.redirect(target.url, { status: 302 });
  }

  try {
    await fsp.access(target.filePath);
  } catch {
    return NextResponse.json({ error: "Stored file missing." }, { status: 404 });
  }

  const { searchParams } = new URL(req.url);
  const forceDownload = searchParams.get("download") === "1";
  const fileName = data.item.fileName || "shared-file";
  const mimeType = data.item.mimeType || "application/octet-stream";
  const disposition = forceDownload ? "attachment" : "inline";
  const encodedName = encodeURIComponent(fileName);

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
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
