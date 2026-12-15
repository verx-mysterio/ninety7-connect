"use client";

import { CheckSquare, Loader2, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ItemWithSender, ScopeType, TaskStatus } from "@/lib/types";

interface TasksModalProps {
  open: boolean;
  currentUserId: string;
  onClose: () => void;
  onJumpToItem: (scopeType: ScopeType, scopeId: string, itemId: string) => void;
  onTaskUpdated?: (updated: ItemWithSender) => void;
}

export function TasksModal({
  open,
  currentUserId,
  onClose,
  onJumpToItem,
  onTaskUpdated,
}: TasksModalProps) {
  const [tasks, setTasks] = useState<ItemWithSender[]>([]);
  const [loading, setLoading] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | TaskStatus>("all");

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/tasks?mine=${onlyMine ? "1" : "0"}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { items: ItemWithSender[] };
        setTasks(data.items || []);
      }
    } finally {
      setLoading(false);
    }
  }, [onlyMine]);

  useEffect(() => {
    if (open) {
      loadTasks();
    }
  }, [open, loadTasks]);

  if (!open) return null;

  const updateStatus = async (item: ItemWithSender, status: TaskStatus) => {
    const res = await fetch(`/api/items/${item.id}/task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assigneeId: item.taskAssigneeId || currentUserId,
        status,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { item: ItemWithSender };
      setTasks((prev) => prev.map((t) => (t.id === item.id ? data.item : t)));
      onTaskUpdated?.(data.item);
    }
  };

  const visible = tasks.filter((t) => statusFilter === "all" || t.taskStatus === statusFilter);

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
            <CheckSquare className="h-5 w-5 text-[#00a884]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Office Tasks & Follow-Ups
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                Track action items assigned across rooms & staff transfers
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={loadTasks}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10"
              title="Refresh tasks"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="Close tasks"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-[#111b21]/50">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOnlyMine(false)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                !onlyMine
                  ? "bg-[#00a884] text-white"
                  : "bg-white text-slate-600 dark:bg-[#202c33] dark:text-slate-300"
              }`}
            >
              All Tasks
            </button>
            <button
              type="button"
              onClick={() => setOnlyMine(true)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                onlyMine
                  ? "bg-[#00a884] text-white"
                  : "bg-white text-slate-600 dark:bg-[#202c33] dark:text-slate-300"
              }`}
            >
              My Tasks
            </button>
          </div>
          <div className="flex items-center gap-1 text-[11px]">
            {(["all", "pending", "in_progress", "done"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg px-2 py-1 font-medium capitalize ${
                  statusFilter === st
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "text-slate-500 hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10"
                }`}
              >
                {st.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {loading && tasks.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-xs text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading office tasks...
            </div>
          ) : visible.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-[#8696a0]">
              No matching tasks yet. Assign any message or file as a task using its task button or composer!
            </div>
          ) : (
            visible.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-[#111b21]"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToItem(t.scopeType, t.scopeId, t.id);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-bold text-slate-900 hover:text-[#00a884] dark:text-white">
                      {t.fileName || t.textContent || "Task Attachment"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696a0]">
                      Assigned to:{" "}
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {t.taskAssigneeName || "Office"}
                      </span>{" "}
                      · By {t.senderName}
                    </div>
                  </button>
                  <select
                    value={t.taskStatus || "pending"}
                    onChange={(e) => updateStatus(t, e.target.value as TaskStatus)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                      t.taskStatus === "done"
                        ? "bg-emerald-600 text-white"
                        : t.taskStatus === "in_progress"
                        ? "bg-amber-500 text-amber-950"
                        : "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100"
                    }`}
                  >
                    <option value="pending">Pending</option>
                    <option value="in_progress">In Progress</option>
                    <option value="done">Done ✓</option>
                  </select>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
