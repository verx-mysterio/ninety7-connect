"use client";

import { Download, ExternalLink, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useState } from "react";
import type { ItemWithSender } from "@/lib/types";
import { formatBytes } from "@/lib/utils";

interface PreviewModalProps {
  item: ItemWithSender | null;
  onClose: () => void;
}

export function PreviewModal({ item, onClose }: PreviewModalProps) {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setZoom(1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item) return null;

  const fileUrl = `/api/files/${item.id}`;
  const downloadUrl = `/api/files/${item.id}?download=1`;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between border-b border-white/10 bg-slate-900/80 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">
            {item.fileName || "Shared Preview"}
          </div>
          <div className="text-xs text-slate-400">
            Sent by {item.senderName}
            {item.fileSize ? ` · ${formatBytes(item.fileSize)}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {item.itemType === "image" && (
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
        className="flex flex-1 items-center justify-center overflow-auto p-4"
        onClick={(e) => e.stopPropagation()}
      >
        {item.itemType === "image" && (
          <img
            src={fileUrl}
            alt={item.fileName || "Shared photo"}
            style={{ transform: `scale(${zoom})`, transformOrigin: "center" }}
            className="max-h-[82vh] max-w-[92vw] rounded-lg object-contain shadow-2xl transition-transform"
          />
        )}

        {item.itemType === "video" && (
          <video
            src={fileUrl}
            controls
            autoPlay
            playsInline
            className="max-h-[82vh] max-w-[92vw] rounded-xl bg-black shadow-2xl"
          />
        )}

        {item.itemType === "pdf" && (
          <iframe
            src={fileUrl}
            title={item.fileName || "PDF Viewer"}
            className="h-[84vh] w-[92vw] max-w-5xl rounded-xl bg-white shadow-2xl"
          />
        )}
      </div>
    </div>
  );
}
