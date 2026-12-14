"use client";

import { Download, FileText, Loader2, Star, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { BootstrapPayload, ItemWithSender, ScopeType } from "@/lib/types";
import { canonicalDmScopeId, formatBytes } from "@/lib/utils";

interface StarredDrawerProps {
  open: boolean;
  bootstrap: BootstrapPayload;
  onClose: () => void;
  onJumpToItem: (scopeType: ScopeType, scopeId: string, title: string, subtitle: string, itemId: string) => void;
  onUnstarredItem: (itemId: string) => void;
}

export function StarredDrawer({
  open,
  bootstrap,
  onClose,
  onJumpToItem,
  onUnstarredItem,
}: StarredDrawerProps) {
  const [items, setItems] = useState<ItemWithSender[]>([]);
  const [loading, setLoading] = useState(false);

  const loadStars = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/stars", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { items: ItemWithSender[] };
        setItems(data.items || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadStars();
    }
  }, [open, loadStars]);

  if (!open || !bootstrap.user) return null;
  const userId = bootstrap.user.id;

  const describeScope = (item: ItemWithSender) => {
    if (item.scopeType === "personal") {
      return { title: "My Devices", subtitle: "Personal transfer" };
    }
    if (item.scopeType === "room") {
      const room = bootstrap.rooms.find((r) => r.id === item.scopeId);
      return {
        title: room?.name || "Room",
        subtitle: room?.description || "Office room",
      };
    }
    const other = bootstrap.staff.find(
      (s) => s.id !== userId && canonicalDmScopeId(userId, s.id) === item.scopeId
    );
    return {
      title: other?.name || "Personal Chat",
      subtitle: other ? `Personal Chat · ${other.title}` : "Personal Chat",
    };
  };

  const handleUnstar = async (itemId: string) => {
    const res = await fetch(`/api/items/${itemId}/star`, { method: "POST" });
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      onUnstarredItem(itemId);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-[#111b21]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#f0f2f5] px-4 py-3.5 dark:border-slate-800 dark:bg-[#202c33]">
          <div className="flex items-center gap-2.5">
            <Star className="h-5 w-5 fill-amber-400 text-amber-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Starred Vault ({items.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                Your saved circulars, PDFs & snippets across all chats
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-500 hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
            aria-label="Close Starred Vault"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5">
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-[#00a884]" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8696a0]">
              <Star className="mx-auto mb-2 h-8 w-8 opacity-35" />
              No starred items yet. Tap the ★ Star button on any message or PDF to save it here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const scope = describeScope(item);
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#202c33]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToItem(
                            item.scopeType,
                            item.scopeId,
                            scope.title,
                            scope.subtitle,
                            item.id
                          );
                          onClose();
                        }}
                        className="truncate font-bold text-[#008069] hover:underline dark:text-[#00a884]"
                      >
                        {item.scopeType === "room" ? `#${scope.title}` : scope.title} · {item.senderName}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUnstar(item.id)}
                        className="rounded p-1 text-slate-400 hover:text-rose-500"
                        title="Remove star"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {item.fileName && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs dark:bg-[#111b21]">
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-semibold text-slate-800 dark:text-slate-100">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-[#00a884]" />
                          <span className="truncate">{item.fileName}</span>
                          <span className="text-[10px] text-slate-400">
                            ({formatBytes(item.fileSize)})
                          </span>
                        </span>
                        <a
                          href={`/api/files/${item.id}?download=1`}
                          className="shrink-0 text-[#00a884] hover:underline"
                          title="Download"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    )}
                    {item.textContent && (
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-slate-700 dark:text-slate-200">
                        {item.textContent}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
