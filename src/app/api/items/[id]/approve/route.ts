import crypto from "node:crypto";
import fsp from "node:fs/promises";
import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { requireAdmin } from "@/lib/auth/guards";
import { publishRealtime } from "@/lib/realtime/bus";
import { getStore } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const store = getStore();
  const existing = await store.getItemById(id);
  if (!existing) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  let newStorageKey: string | null = null;
  let newFileSize: number | null = null;
  let stampedPdf = false;

  const isPdf =
    Boolean(existing.storageKey) &&
    (existing.mimeType === "application/pdf" ||
      Boolean(existing.fileName && existing.fileName.toLowerCase().endsWith(".pdf")));

  if (isPdf && existing.storageKey) {
    try {
      const target = await store.getFileReadTarget(
        existing.storageKey,
        existing.fileName || "document.pdf"
      );
      let rawBytes: Uint8Array | null = null;
      if (target.mode === "local_path") {
        rawBytes = await fsp.readFile(target.filePath);
      } else {
        const res = await fetch(target.url);
        if (res.ok) {
          rawBytes = new Uint8Array(await res.arrayBuffer());
        }
      }

      if (rawBytes) {
        const pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
        const pages = pdfDoc.getPages();
        if (pages.length > 0) {
          const firstPage = pages[0];
          const { width } = firstPage.getSize();
          const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
          const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

          const dateLabel = new Date().toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });
          const headerText = "ADMIN APPROVED";
          const byText = `${auth.session.user.name} · ${dateLabel}`;

          const boxWidth = Math.min(220, Math.max(150, byText.length * 6.2 + 24));
          const boxHeight = 36;
          const x = Math.max(16, width - boxWidth - 20);
          const y = 20;

          firstPage.drawRectangle({
            x,
            y,
            width: boxWidth,
            height: boxHeight,
            color: rgb(0.93, 0.99, 0.96),
            borderColor: rgb(0.02, 0.59, 0.41),
            borderWidth: 1.5,
          });
          firstPage.drawText(headerText, {
            x: x + 10,
            y: y + 20,
            size: 9,
            font: fontBold,
            color: rgb(0.02, 0.48, 0.34),
          });
          firstPage.drawText(byText, {
            x: x + 10,
            y: y + 8,
            size: 8,
            font: fontReg,
            color: rgb(0.07, 0.28, 0.21),
          });

          const stampedBytes = Buffer.from(await pdfDoc.save());
          const safeName = (existing.fileName || "document.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
          const stampedKey = `${existing.scopeType}/${existing.scopeId}/${crypto.randomUUID()}-approved-${safeName}`;
          await store.writeFileBytes(stampedKey, stampedBytes, "application/pdf");
          newStorageKey = stampedKey;
          newFileSize = stampedBytes.byteLength;
          stampedPdf = true;
        }
      }
    } catch {
      // Fallback to metadata-only approval badge if PDF uses custom encryption or fails parse
    }
  }

  const updated = await store.markItemApproved(id, auth.session.user.id, {
    newStorageKey,
    newFileSize,
  });
  if (!updated) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  await store.addAuditLog({
    actorUserId: auth.session.user.id,
    actorName: auth.session.user.name,
    action: "item_approved",
    targetLabel: updated.fileName || updated.textContent?.slice(0, 40) || "Official circular",
    details: stampedPdf ? "Stamped PDF & approved" : "Official approval badge added",
  });

  publishRealtime({
    type: "item:approved",
    itemId: updated.id,
    scopeType: updated.scopeType,
    scopeId: updated.scopeId,
    approvedBy: updated.approvedBy || auth.session.user.id,
    approvedByName: updated.approvedByName || auth.session.user.name,
    approvedAt: updated.approvedAt || new Date().toISOString(),
  });
  return NextResponse.json({ item: updated, stampedPdf });
}
