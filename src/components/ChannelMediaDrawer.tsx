"use client";

import {
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  Film,
  FolderOpen,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  Search,
  Volume2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ItemWithSender, ScopeType } from "@/lib/types";
import { extractUrls, formatBytes } from "@/lib/utils";

interface ChannelMediaDrawerProps {
  open: boolean;
  scopeType: ScopeType;
  scopeId: string;
  title: string;
  initialItems: ItemWithSender[];
  onClose: () => void;
  onPreviewItem: (item: ItemWithSender) => void;
}

type DrawerTab = "media" | "docs" | "links";

export function ChannelMediaDrawer({
  open,
  scopeType,
  scopeId,
  title,
  initialItems,
  onClose,
  onPreviewItem,
}: ChannelMediaDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("media");
  const [extraMedia, setExtraMedia] = useState<ItemWithSender[]>([]);
  const [extraDocs, setExtraDocs] = useState<ItemWithSender[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreMedia, setHasMoreMedia] = useState(true);
  const [hasMoreDocs, setHasMoreDocs] = useState(true);
  const [filterText, setFilterText] = useState("");
  const [serverMatches, setServerMatches] = useState<ItemWithSender[]>([]);

  useEffect(() => {
    setExtraMedia([]);
    setExtraDocs([]);
    setHasMoreMedia(true);
    setHasMoreDocs(true);
    setFilterText("");
    setServerMatches([]);
  }, [scopeType, scopeId]);

  useEffect(() => {
    const clean = filterText.trim();
    if (!open || !clean) {
      setServerMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/items?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&q=${encodeURIComponent(clean)}&limit=100`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = (await res.json()) as { items?: ItemWithSender[] };
          setServerMatches(data.items || []);
        }
      } catch {
        // Ignore silent filter error
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [open, filterText, scopeType, scopeId]);

  const mergedItems = useMemo(() => {
    const map = new Map<string, ItemWithSender>();
    for (const i of initialItems) map.set(i.id, i);
    for (const i of extraMedia) map.set(i.id, i);
    for (const i of extraDocs) map.set(i.id, i);
    for (const i of serverMatches) map.set(i.id, i);
    const needle = filterText.trim().toLowerCase();
    const list = Array.from(map.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    if (!needle) return list;
    return list.filter(
      (i) =>
        (i.fileName && i.fileName.toLowerCase().includes(needle)) ||
        (i.textContent && i.textContent.toLowerCase().includes(needle)) ||
        i.senderName.toLowerCase().includes(needle)
    );
  }, [initialItems, extraMedia, extraDocs, serverMatches, filterText]);

  const mediaItems = useMemo(
    () => mergedItems.filter((i) => i.itemType === "image" || i.itemType === "video"),
    [mergedItems]
  );

  const docItems = useMemo(
    () =>
      mergedItems.filter(
        (i) => i.itemType === "pdf" || i.itemType === "file" || i.itemType === "audio"
      ),
    [mergedItems]
  );

  const linkItems = useMemo(() => {
    const out: Array<{ url: string; item: ItemWithSender }> = [];
    for (const item of mergedItems) {
      if (!item.textContent) continue;
      for (const url of extractUrls(item.textContent)) {
        out.push({ url, item });
      }
    }
    return out;
  }, [mergedItems]);

  const loadOlderFromServer = useCallback(async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      if (tab === "media") {
        const oldest = mediaItems[mediaItems.length - 1]?.createdAt;
        const [imgRes, vidRes] = await Promise.all([
          fetch(
            `/api/items?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&itemType=image&limit=40${
              oldest ? `&before=${encodeURIComponent(oldest)}` : ""
            }`
          ),
          fetch(
            `/api/items?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&itemType=video&limit=40${
              oldest ? `&before=${encodeURIComponent(oldest)}` : ""
            }`
          ),
        ]);
        const [imgJson, vidJson] = await Promise.all([
          imgRes.ok ? imgRes.json() : { items: [], hasMore: false },
          vidRes.ok ? vidRes.json() : { items: [], hasMore: false },
        ]);
        const next = [...(imgJson.items || []), ...(vidJson.items || [])] as ItemWithSender[];
        setExtraMedia((prev) => {
          const map = new Map(prev.map((i) => [i.id, i]));
          for (const it of next) map.set(it.id, it);
          return Array.from(map.values());
        });
        setHasMoreMedia(Boolean(imgJson.hasMore || vidJson.hasMore || next.length > 0));
      } else {
        const oldest = docItems[docItems.length - 1]?.createdAt;
        const [pdfRes, fileRes, audioRes] = await Promise.all([
          fetch(
            `/api/items?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&itemType=pdf&limit=40${
              oldest ? `&before=${encodeURIComponent(oldest)}` : ""
            }`
          ),
          fetch(
            `/api/items?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&itemType=file&limit=40${
              oldest ? `&before=${encodeURIComponent(oldest)}` : ""
            }`
          ),
          fetch(
            `/api/items?scopeType=${scopeType}&scopeId=${encodeURIComponent(scopeId)}&itemType=audio&limit=40${
              oldest ? `&before=${encodeURIComponent(oldest)}` : ""
            }`
          ),
        ]);
        const [pJson, fJson, aJson] = await Promise.all([
          pdfRes.ok ? pdfRes.json() : { items: [], hasMore: false },
          fileRes.ok ? fileRes.json() : { items: [], hasMore: false },
          audioRes.ok ? audioRes.json() : { items: [], hasMore: false },
        ]);
        const next = [
          ...(pJson.items || []),
          ...(fJson.items || []),
          ...(aJson.items || []),
        ] as ItemWithSender[];
        setExtraDocs((prev) => {
          const map = new Map(prev.map((i) => [i.id, i]));
          for (const it of next) map.set(it.id, it);
          return Array.from(map.values());
        });
        setHasMoreDocs(Boolean(pJson.hasMore || fJson.hasMore || aJson.hasMore || next.length > 0));
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [docItems, loadingOlder, mediaItems, scopeId, scopeType, tab]);

  // Automatically fetch older media/docs on first open so archived files are immediately visible
  useEffect(() => {
    if (open && extraMedia.length === 0 && extraDocs.length === 0) {
      loadOlderFromServer().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-[#111b21]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#f0f2f5] px-4 py-3.5 dark:border-slate-800 dark:bg-[#202c33]">
          <div className="flex min-w-0 items-center gap-2.5">
            <FolderOpen className="h-5 w-5 shrink-0 text-[#00a884]" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {title} · Media, Docs & Links
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                Browse all shared photos, videos, PDFs, voice notes & links
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-500 hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            aria-label="Close Media Drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* WhatsApp-style Tabs */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111b21]">
          <button
            type="button"
            onClick={() => setTab("media")}
            className={`py-2.5 text-xs font-bold transition ${
              tab === "media"
                ? "border-b-2 border-[#00a884] text-[#00a884]"
                : "text-slate-500 hover:text-slate-800 dark:text-[#8696a0]"
            }`}
          >
            Media ({mediaItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("docs")}
            className={`py-2.5 text-xs font-bold transition ${
              tab === "docs"
                ? "border-b-2 border-[#00a884] text-[#00a884]"
                : "text-slate-500 hover:text-slate-800 dark:text-[#8696a0]"
            }`}
          >
            Docs ({docItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("links")}
            className={`py-2.5 text-xs font-bold transition ${
              tab === "links"
                ? "border-b-2 border-[#00a884] text-[#00a884]"
                : "text-slate-500 hover:text-slate-800 dark:text-[#8696a0]"
            }`}
          >
            Links ({linkItems.length})
          </button>
        </div>

        <div className="border-b border-slate-200 bg-slate-50/80 px-3.5 py-2 dark:border-slate-800 dark:bg-[#111b21]">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-[#202c33]">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Find file, PDF, or photo by name..."
              className="w-full bg-transparent text-xs outline-none dark:text-white"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5">
          {tab === "media" && (
            <>
              {mediaItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8696a0]">
                  <ImageIcon className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  No photos or videos shared here yet.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {mediaItems.map((item) => (
                    <div
                      key={item.id}
                      className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-[#202c33]"
                    >
                      <button
                        type="button"
                        onClick={() => onPreviewItem(item)}
                        className="block h-full w-full"
                        title={`${item.fileName || "Media"} · ${item.senderName}`}
                      >
                        {item.itemType === "image" ? (
                          <img
                            src={`/api/files/${item.id}`}
                            alt={item.fileName || "Photo"}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover transition group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 p-2 text-white">
                            <Film className="h-6 w-6 text-[#00a884]" />
                            <span className="mt-1 w-full truncate text-center text-[10px]">
                              {item.fileName || "Video"}
                            </span>
                          </div>
                        )}
                      </button>
                      <a
                        href={`/api/files/${item.id}?download=1`}
                        className="absolute right-1 bottom-1 rounded-md bg-black/65 p-1 text-white opacity-90 hover:bg-black"
                        title="Save"
                      >
                        <Download className="h-3 w-3" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
              {hasMoreMedia && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={loadOlderFromServer}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
                  >
                    {loadingOlder ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <History className="h-3.5 w-3.5 text-[#00a884]" />
                    )}
                    Load older photos & videos
                  </button>
                </div>
              )}
            </>
          )}

          {tab === "docs" && (
            <>
              {docItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8696a0]">
                  <FileText className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  No PDFs, documents, or voice notes shared yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {docItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-[#202c33]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#00a884]/15 text-[#00a884]">
                          {item.itemType === "pdf" ? (
                            <FileText className="h-4 w-4" />
                          ) : item.itemType === "audio" ? (
                            <Volume2 className="h-4 w-4" />
                          ) : (
                            <FileIcon className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {item.fileName || "Shared Document"}
                          </div>
                          <div className="truncate text-[10.5px] text-slate-500 dark:text-[#8696a0]">
                            {formatBytes(item.fileSize)} · {item.senderName} ·{" "}
                            {new Date(item.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {(item.itemType === "pdf" ||
                          /\.(pdf|xlsx|csv|tsv|txt|log|json)$/i.test(item.fileName || "") ||
                          Boolean(item.mimeType?.startsWith("text/")) ||
                          Boolean(item.mimeType?.includes("spreadsheetml")) ||
                          Boolean(item.mimeType?.includes("csv"))) && (
                          <button
                            type="button"
                            onClick={() => onPreviewItem(item)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111b21] dark:text-slate-200"
                            title="Preview document"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <a
                          href={`/api/files/${item.id}?download=1`}
                          className="rounded-lg bg-[#00a884] p-1.5 text-white hover:bg-[#008f6f]"
                          title="Download"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {hasMoreDocs && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={loadOlderFromServer}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
                  >
                    {loadingOlder ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <History className="h-3.5 w-3.5 text-[#00a884]" />
                    )}
                    Load older files & PDFs
                  </button>
                </div>
              )}
            </>
          )}

          {tab === "links" && (
            <>
              {linkItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8696a0]">
                  <Link2 className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  No links shared here yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {linkItems.map(({ url, item }, idx) => (
                    <a
                      key={`${item.id}-${idx}`}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 hover:border-[#00a884] dark:border-slate-800 dark:bg-[#202c33]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-[#027eb5] dark:text-[#53bdeb]">
                          {url}
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-500 dark:text-[#8696a0]">
                          Shared by {item.senderName} ·{" "}
                          {new Date(item.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </a>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
