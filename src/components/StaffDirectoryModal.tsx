"use client";

import { Crown, MessageCircle, Search, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { BootstrapPayload } from "@/lib/types";

interface StaffDirectoryModalProps {
  open: boolean;
  currentUserId: string;
  staff: BootstrapPayload["staff"];
  onClose: () => void;
  onStartDm: (userId: string) => void;
}

export function StaffDirectoryModal({
  open,
  currentUserId,
  staff,
  onClose,
  onStartDm,
}: StaffDirectoryModalProps) {
  const [query, setQuery] = useState("");

  const grouped = useMemo(() => {
    const clean = query.trim().toLowerCase();
    const active = staff.filter((s) => s.status !== "revoked");
    const filtered = clean
      ? active.filter(
          (s) =>
            s.name.toLowerCase().includes(clean) ||
            s.title.toLowerCase().includes(clean) ||
            s.roleName.toLowerCase().includes(clean)
        )
      : active;

    const groups = new Map<string, BootstrapPayload["staff"]>();
    for (const member of filtered) {
      const key = member.role === "admin" ? "Admins & Principal" : member.roleName || "School Staff";
      const arr = groups.get(key) || [];
      arr.push(member);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [staff, query]);

  if (!open) return null;

  const isOnline = (lastSeenAt: string | null) =>
    Boolean(lastSeenAt && Date.now() - new Date(lastSeenAt).getTime() <= 3 * 60_000);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#00a884]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                School Staff Directory
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                {staff.filter((s) => s.status !== "revoked").length} active office staff · 1-tap direct transfer
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close staff directory"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-100 px-5 py-2.5 dark:border-slate-800">
          <div className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-1.5 dark:bg-[#111b21]">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search teacher, clerk, office, department..."
              className="w-full bg-transparent text-xs outline-none dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No matching staff found.</div>
          ) : (
            grouped.map(([groupName, members]) => (
              <div key={groupName}>
                <div className="mb-1.5 px-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  {groupName} ({members.length})
                </div>
                <div className="space-y-1.5">
                  {members.map((m) => {
                    const online = isOnline(m.lastSeenAt || null);
                    const isMe = m.id === currentUserId;
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-700/80 dark:bg-[#111b21]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                online ? "bg-emerald-500" : "bg-slate-400"
                              }`}
                              title={online ? "Online recently" : "Offline"}
                            />
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {m.name} {isMe && "(You)"}
                            </span>
                            {m.role === "admin" && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-300">
                                <Crown className="h-2.5 w-2.5" />
                                Admin
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate pl-4 text-[11px] text-slate-500 dark:text-[#8696a0]">
                            {m.title} · {online ? "Online now" : "Offline"}
                          </div>
                        </div>

                        {!isMe && (
                          <button
                            type="button"
                            onClick={() => {
                              onStartDm(m.id);
                              onClose();
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#00a884] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#008f6f]"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Chat
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
