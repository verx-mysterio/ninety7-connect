"use client";

import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { parseCsvOrTsv, parseXlsxBuffer, type ParsedSheet } from "@/lib/spreadsheet";
import type { ItemWithSender, Role } from "@/lib/types";
import { formatBytes } from "@/lib/utils";

interface PreviewModalProps {
  item: ItemWithSender | null;
  currentUserRole?: Role;
  viewerName?: string;
  onItemUpdated?: (updated: ItemWithSender) => void;
  onClose: () => void;
}

function getPreviewKind(item: ItemWithSender): "image" | "video" | "pdf" | "xlsx" | "csv" | "text" | "other" {
  const name = (item.fileName || "").toLowerCase();
  const mime = (item.mimeType || "").toLowerCase();
  if (item.itemType === "image") return "image";
  if (item.itemType === "video") return "video";
  if (item.itemType === "pdf" || name.endsWith(".pdf") || mime.includes("pdf")) return "pdf";
  if (name.endsWith(".xlsx") || mime.includes("spreadsheetml")) return "xlsx";
  if (name.endsWith(".csv") || name.endsWith(".tsv") || mime.includes("csv")) return "csv";
  if (name.endsWith(".txt") || name.endsWith(".log") || name.endsWith(".json") || mime.startsWith("text/")) {
    return "text";
  }
  return "other";
}

export function PreviewModal({
  item,
  currentUserRole,
  viewerName = "Ninety7 Staff",
  onItemUpdated,
  onClose,
}: PreviewModalProps) {
  const [zoom, setZoom] = useState(1);
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [plainText, setPlainText] = useState<string | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState("");
  const [approving, setApproving] = useState(false);

  const kind = item ? getPreviewKind(item) : "other";
  const fileUrl = item ? `/api/files/${item.id}` : "";
  const downloadUrl = item ? `/api/files/${item.id}?download=1` : "";

  useEffect(() => {
    setZoom(1);
    setSheets([]);
    setActiveSheetIdx(0);
    setPlainText(null);
    setDocError("");

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item?.id, onClose]);

  useEffect(() => {
    if (!item || !item.storageKey) return;
    if (kind !== "xlsx" && kind !== "csv" && kind !== "text") return;

    let cancelled = false;
    setDocLoading(true);
    setDocError("");

    fetch(fileUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load file preview");
        if (kind === "xlsx") {
          const buf = await res.arrayBuffer();
          const parsed = await parseXlsxBuffer(buf);
          if (!cancelled) setSheets(parsed);
        } else if (kind === "csv") {
          const text = await res.text();
          const delim = (item.fileName || "").toLowerCase().endsWith(".tsv") ? "\t" : ",";
          if (!cancelled) setSheets(parseCsvOrTsv(text, delim));
        } else {
          const text = await res.text();
          if (!cancelled) setPlainText(text.slice(0, 120_000));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDocError(err instanceof Error ? err.message : "Could not parse document preview");
        }
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item, kind, fileUrl]);

  if (!item) return null;

  async function handleApproveAndStamp() {
    if (!item || approving) return;
    setApproving(true);
    try {
      const res = await fetch(`/api/items/${item.id}/approve`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setDocError(data.error || "Could not approve item");
        return;
      }
      if (data.item) {
        onItemUpdated?.(data.item as ItemWithSender);
      }
    } catch {
      setDocError("Network error while approving.");
    } finally {
      setApproving(false);
    }
  }

  const currentSheet = sheets[activeSheetIdx] || sheets[0];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-900/90 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold">
              {item.fileName || "Shared Preview"}
            </span>
            {item.approvedAt && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Approved{item.approvedByName ? ` by ${item.approvedByName}` : ""}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400">
            Sent by {item.senderName}
            {item.fileSize ? ` · ${formatBytes(item.fileSize)}` : ""}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {kind === "image" && (
            <>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="rounded-lg border border-white/15 bg-white/10 p-2 text-slate-200 hover:bg-white/20"
                title="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="rounded-lg border border-white/15 bg-white/10 p-2 text-slate-200 hover:bg-white/20"
                title="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </>
          )}

          {currentUserRole === "admin" && !item.approvedAt && (
            <button
              type="button"
              onClick={handleApproveAndStamp}
              disabled={approving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              {approving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              {kind === "pdf" ? "Approve & Stamp PDF" : "Approve Official"}
            </button>
          )}

          <a
            href={fileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open
          </a>
          <a
            href={downloadUrl}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </a>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        className="relative flex flex-1 flex-col items-center justify-center overflow-auto p-4"
        onClick={(e) => e.stopPropagation()}
      >
        {item.viewOnce && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-16 z-10 flex flex-wrap items-center justify-around gap-12 overflow-hidden opacity-20 select-none"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="-rotate-24 text-center text-sm font-black tracking-widest text-rose-400 uppercase"
              >
                CONFIDENTIAL · {viewerName} · {new Date().toLocaleDateString()}
              </div>
            ))}
          </div>
        )}
        {docError && (
          <div className="mb-3 rounded-xl bg-rose-500/20 px-4 py-2 text-xs text-rose-200">
            {docError}
          </div>
        )}

        {kind === "image" && (
          <img
            src={fileUrl}
            alt={item.fileName || "Shared photo"}
            style={{ transform: `scale(${zoom})`, transformOrigin: "center" }}
            className="max-h-[82vh] max-w-[92vw] rounded-lg object-contain shadow-2xl transition-transform"
          />
        )}

        {kind === "video" && (
          <video
            src={fileUrl}
            controls
            autoPlay
            playsInline
            className="max-h-[82vh] max-w-[92vw] rounded-xl bg-black shadow-2xl"
          />
        )}

        {kind === "pdf" && (
          <iframe
            src={`${fileUrl}${item.approvedAt ? `#v=${encodeURIComponent(item.approvedAt)}` : ""}`}
            title={item.fileName || "PDF Viewer"}
            className="h-[84vh] w-[92vw] max-w-5xl rounded-xl bg-white shadow-2xl"
          />
        )}

        {(kind === "xlsx" || kind === "csv") && (
          <div className="flex h-[82vh] w-[94vw] max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-white shadow-2xl dark:bg-[#111b21]">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-[#202c33]">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-100">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Spreadsheet Preview</span>
              </div>
              {sheets.length > 1 && (
                <div className="flex flex-wrap gap-1">
                  {sheets.map((s, idx) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => setActiveSheetIdx(idx)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        idx === activeSheetIdx
                          ? "bg-[#00a884] text-white"
                          : "bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {docLoading ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Parsing spreadsheet...
              </div>
            ) : currentSheet && currentSheet.rows.length > 0 ? (
              <div className="flex-1 overflow-auto">
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-emerald-50 text-emerald-950 dark:bg-[#1b2932] dark:text-emerald-200">
                    <tr>
                      <th className="border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-400 dark:border-slate-700">
                        #
                      </th>
                      {currentSheet.rows[0].map((cell, ci) => (
                        <th
                          key={ci}
                          className="border border-slate-200 px-3 py-1.5 font-bold whitespace-nowrap dark:border-slate-700"
                        >
                          {cell || `Col ${ci + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {currentSheet.rows.slice(1).map((row, ri) => (
                      <tr
                        key={ri}
                        className="odd:bg-white even:bg-slate-50/70 dark:odd:bg-[#111b21] dark:even:bg-[#152229]"
                      >
                        <td className="border border-slate-200 px-2.5 py-1 text-[10px] text-slate-400 dark:border-slate-800">
                          {ri + 2}
                        </td>
                        {currentSheet.rows[0].map((_, ci) => (
                          <td
                            key={ci}
                            className="max-w-[260px] truncate border border-slate-200 px-3 py-1 text-slate-800 dark:border-slate-800 dark:text-slate-200"
                            title={row[ci] || ""}
                          >
                            {row[ci] || ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-slate-400">
                Empty spreadsheet
              </div>
            )}
          </div>
        )}

        {kind === "text" && (
          <div className="h-[80vh] w-[92vw] max-w-4xl overflow-auto rounded-2xl border border-white/15 bg-slate-900 p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-100 shadow-2xl">
            {docLoading ? "Loading file text..." : plainText || "(Empty file)"}
          </div>
        )}
      </div>
    </div>
  );
}
