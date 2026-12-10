"use client";

import { jsPDF } from "jspdf";
import { Camera, FileText, Loader2, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";

interface ScanToPdfModalProps {
  open: boolean;
  onClose: () => void;
  onCreatedPdf: (pdfFile: File) => Promise<void>;
}

interface CapturedPage {
  id: string;
  previewUrl: string;
  file: File;
}

function readImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.width || 800, height: img.height || 1000 });
    img.onerror = () => reject(new Error("Could not load image"));
    img.src = dataUrl;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function ScanToPdfModal({ open, onClose, onCreatedPdf }: ScanToPdfModalProps) {
  const [pages, setPages] = useState<CapturedPage[]>([]);
  const [pdfTitle, setPdfTitle] = useState(`Scan-${new Date().toISOString().slice(0, 10)}`);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const next: CapturedPage[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      next.push({
        id: `${Date.now()}-${Math.random()}`,
        previewUrl: URL.createObjectURL(f),
        file: f,
      });
    }
    setPages((prev) => [...prev, ...next]);
    setError(null);
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleGenerateAndSend = async () => {
    if (pages.length === 0 || building) return;
    setBuilding(true);
    setError(null);
    try {
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 8;

      for (let i = 0; i < pages.length; i++) {
        if (i > 0) pdf.addPage();
        const dataUrl = await fileToDataUrl(pages[i].file);
        const dims = await readImageDimensions(dataUrl);
        const maxW = pageW - margin * 2;
        const maxH = pageH - margin * 2;
        const ratio = Math.min(maxW / dims.width, maxH / dims.height);
        const drawW = dims.width * ratio;
        const drawH = dims.height * ratio;
        const x = (pageW - drawW) / 2;
        const y = (pageH - drawH) / 2;
        const format = pages[i].file.type.includes("png") ? "PNG" : "JPEG";
        pdf.addImage(dataUrl, format, x, y, drawW, drawH);
      }

      const cleanName = (pdfTitle.trim() || "scanned-document").replace(/\.pdf$/i, "") + ".pdf";
      const blob = pdf.output("blob");
      const pdfFile = new File([blob], cleanName, { type: "application/pdf" });

      await onCreatedPdf(pdfFile);
      for (const p of pages) URL.revokeObjectURL(p.previewUrl);
      setPages([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to build PDF");
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-700/70">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-300">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Scan Photos to PDF
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8696a0]">
                Snap bills, forms, or notes and combine them into one PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              PDF File Name
            </label>
            <input
              value={pdfTitle}
              onChange={(e) => setPdfTitle(e.target.value)}
              placeholder="Accounts-Receipt"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Camera className="h-4 w-4" />
              Take Photo
            </button>
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111b21] dark:text-slate-200"
            >
              <Plus className="h-4 w-4" />
              Pick Photos
            </button>
          </div>

          {pages.length > 0 && (
            <div className="grid grid-cols-3 gap-2.5">
              {pages.map((p, idx) => (
                <div
                  key={p.id}
                  className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700"
                >
                  <img src={p.previewUrl} alt={`Page ${idx + 1}`} className="h-28 w-full object-cover" />
                  <span className="absolute top-1 left-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removePage(p.id)}
                    className="absolute top-1 right-1 rounded-md bg-rose-600 p-1 text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3 dark:border-slate-700/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pages.length === 0 || building}
            onClick={handleGenerateAndSend}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-40"
          >
            {building && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {building ? "Creating PDF..." : `Send ${pages.length || ""} Page PDF`}
          </button>
        </div>
      </div>
    </div>
  );
}
