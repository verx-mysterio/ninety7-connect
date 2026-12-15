"use client";

import { FileText, Hash, Laptop, Loader2, Search, User as UserIcon, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { BootstrapPayload, ItemWithSender, ScopeType } from "@/lib/types";
import { canonicalDmScopeId } from "@/lib/utils";

interface GlobalSearchModalProps {
  open: boolean;
  bootstrap: BootstrapPayload;
  onClose: () => void;
  onJumpToItem: (scopeType: ScopeType, scopeId: string, title: string, subtitle: string, itemId: string) => void;
}

export function GlobalSearchModal({
  open,
  bootstrap,
  onClose,
  onJumpToItem,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ItemWithSender[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      return;
    }
    const clean = query.trim();
    if (!clean) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(clean)}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as { items: ItemWithSender[] };
          setResults(data.items || []);
        }
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [open, query]);

  if (!open || !bootstrap.user) return null;
  const userId = bootstrap.user.id;

  const describeScope = (item: ItemWithSender) => {
    if (item.scopeType === "personal") {
      return { title: "My Devices", subtitle: "Personal cross-device transfer" };
    }
    if (item.scopeType === "room") {
      const room = bootstrap.rooms.find((r) => r.id === item.scopeId);
      return {
        title: `#${room?.name || "Room"}`,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/65 p-4 pt-12 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-700/70">
          <Search className="h-4.5 w-4.5 shrink-0 text-[#00a884]" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search text, PDFs, files & circulars across ALL rooms and chats..."
            className="flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
          />
          {searching && <Loader2 className="h-4 w-4 animate-spin text-[#00a884]" />}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close global search"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {!query.trim() ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8696a0]">
              Type a keyword, filename, or circular topic to search across My Devices, all Office Rooms, and Personal Chats.
            </div>
          ) : results.length === 0 && !searching ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-[#8696a0]">
              No matching messages or files found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-2">
              {results.map((item) => {
                const scope = describeScope(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onJumpToItem(
                        item.scopeType,
                        item.scopeId,
                        scope.title.replace(/^#/, ""),
                        scope.subtitle,
                        item.id
                      );
                      onClose();
                    }}
                    className="flex w-full items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-left transition hover:border-[#00a884] dark:border-slate-800 dark:bg-[#111b21]"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#00a884]/15 text-[#00a884]">
                      {item.scopeType === "personal" ? (
                        <Laptop className="h-4 w-4" />
                      ) : item.scopeType === "room" ? (
                        <Hash className="h-4 w-4" />
                      ) : (
                        <UserIcon className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-[#008069] dark:text-[#00a884]">
                          {scope.title} · {item.senderName}
                        </span>
                        <span className="text-slate-400">
                          {new Date(item.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      {item.fileName && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                          <FileText className="h-3.5 w-3.5 text-rose-500" />
                          {item.fileName}
                        </div>
                      )}
                      {item.textContent && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-[#aebac1]">
                          {item.textContent}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
