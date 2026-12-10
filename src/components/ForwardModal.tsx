"use client";

import { Forward, Hash, Laptop, Loader2, User as UserIcon, X } from "lucide-react";
import { useState } from "react";
import type { BootstrapPayload, ItemWithSender, ScopeType } from "@/lib/types";
import { canonicalDmScopeId } from "@/lib/utils";

interface ForwardModalProps {
  item: ItemWithSender | null;
  bootstrap: BootstrapPayload;
  onClose: () => void;
  onForwarded: (targetLabel: string) => void;
}

export function ForwardModal({ item, bootstrap, onClose, onForwarded }: ForwardModalProps) {
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!item || !bootstrap.user) return null;
  const user = bootstrap.user;

  const forwardTo = async (scopeType: ScopeType, scopeId: string, label: string) => {
    const key = `${scopeType}:${scopeId}`;
    setSendingKey(key);
    setError(null);
    try {
      const res = await fetch(`/api/items/${item.id}/forward`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetScopeType: scopeType, targetScopeId: scopeId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to forward");
      }
      onForwarded(label);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to forward");
    } finally {
      setSendingKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-700/70">
          <div className="flex items-center gap-2">
            <Forward className="h-5 w-5 text-[#00a884]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Forward Without Re-Uploading
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-[#8696a0]">
                {item.fileName || item.textContent?.slice(0, 45) || "Item"}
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

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={sendingKey !== null}
            onClick={() => forwardTo("personal", user.id, "My Devices")}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <span className="flex items-center gap-2.5">
              <Laptop className="h-4 w-4 text-indigo-500" />
              My Devices (Saved)
            </span>
            {sendingKey === `personal:${user.id}` && <Loader2 className="h-4 w-4 animate-spin" />}
          </button>

          <div className="pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Office Rooms
          </div>
          {bootstrap.rooms.map((r) => (
            <button
              key={r.id}
              type="button"
              disabled={sendingKey !== null}
              onClick={() => forwardTo("room", r.id, `#${r.name}`)}
              className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <span className="flex items-center gap-2.5">
                <Hash className="h-4 w-4 text-sky-500" />
                {r.name}
              </span>
              {sendingKey === `room:${r.id}` && <Loader2 className="h-4 w-4 animate-spin" />}
            </button>
          ))}

          <div className="pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Personal Chats
          </div>
          {bootstrap.staff
            .filter((s) => s.id !== user.id)
            .map((s) => {
              const dmId = canonicalDmScopeId(user.id, s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={sendingKey !== null}
                  onClick={() => forwardTo("dm", dmId, s.name)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <UserIcon className="h-4 w-4 text-[#00a884]" />
                    {s.name} <span className="font-normal text-slate-400">({s.title})</span>
                  </span>
                  {sendingKey === `dm:${dmId}` && <Loader2 className="h-4 w-4 animate-spin" />}
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
}
