"use client";

import {
  BellRing,
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  Film,
  Flame,
  Forward,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Pause,
  Pencil,
  Pin,
  Play,
  Reply,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  Volume2,
  XCircle,
} from "lucide-react";
import { memo, useMemo, useRef, useState } from "react";
import type { ActionFormStatus, ItemWithSender, Role, TaskStatus } from "@/lib/types";
import { extractUrls, formatBytes } from "@/lib/utils";
import { LinkPreviewChips } from "./LinkPreviewChips";

function renderMentionText(text: string, myName: string) {
  const parts = text.split(/(@all|@[A-Za-z0-9_.\- ]{2,24})/g);
  return parts.map((part, idx) => {
    if (!part.startsWith("@") || part.length < 2) {
      return <span key={idx}>{part}</span>;
    }
    const lower = part.slice(1).trim().toLowerCase();
    const isMe = lower === "all" || lower === myName.toLowerCase();
    return (
      <span
        key={idx}
        className={`rounded px-1 py-0.2 font-semibold ${
          isMe
            ? "bg-amber-400/35 text-amber-950 ring-1 ring-amber-500/40 dark:bg-amber-400/25 dark:text-amber-200"
            : "bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300"
        }`}
      >
        {part}
      </span>
    );
  });
}

function VoiceNotePlayer({
  fileUrl,
  downloadUrl,
  fileName,
}: {
  fileUrl: string;
  downloadUrl: string;
  fileName: string | null;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      el.playbackRate = speed;
      el.play().catch(() => {});
    }
  };

  const cycleSpeed = () => {
    const next: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const formatSec = (sec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="mb-1.5 rounded-xl bg-black/5 p-2.5 dark:bg-black/25">
      <audio
        ref={audioRef}
        src={fileUrl}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          const dur = e.currentTarget.duration || 1;
          setProgress((cur / dur) * 100);
        }}
      />
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Volume2 className="h-3.5 w-3.5 text-[#00a884]" />
          {fileName || "Voice Note"}
        </span>
        <a href={downloadUrl} className="font-semibold hover:underline">
          Save
        </a>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={togglePlay}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white hover:bg-[#008f6f]"
          aria-label={playing ? "Pause voice note" : "Play voice note"}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
        </button>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/15 dark:bg-white/15">
          <div
            className="h-full rounded-full bg-[#00a884] transition-all"
            style={{ width: `${Math.min(100, progress)}%` }}
          />
        </div>
        <span className="text-[10px] font-mono opacity-75">{formatSec(duration)}</span>
        <button
          type="button"
          onClick={cycleSpeed}
          className="rounded-md bg-black/10 px-1.5 py-0.5 text-[10px] font-bold hover:bg-black/20 dark:bg-white/15"
          title="Change voice playback speed"
        >
          {speed}×
        </button>
      </div>
    </div>
  );
}

export interface ChatMessageRowProps {
  item: ItemWithSender;
  currentUserId: string;
  currentUserName: string;
  currentUserRole?: Role;
  staffMembers?: Array<{ id: string; name: string }>;
  isDelivered?: boolean;
  canSendText: boolean;
  canDelete: boolean;
  canPin: boolean;
  selectMode: boolean;
  isSelected: boolean;
  onToggleSelect: (itemId: string, selected: boolean) => void;
  onReply: (item: ItemWithSender) => void;
  onForward: (item: ItemWithSender) => void;
  onTogglePin: (itemId: string) => void;
  onToggleReaction: (itemId: string, reaction: string) => void;
  onToggleAck: (itemId: string) => void;
  onVotePoll: (itemId: string, optionId: string) => void;
  onToggleStar: (itemId: string) => void;
  onOpenShareLink: (item: ItemWithSender) => void;
  onEditItem?: (itemId: string, newText: string) => Promise<void> | void;
  onSetTask?: (itemId: string, assigneeId: string | null, status: TaskStatus) => void;
  onApproveItem?: (itemId: string) => void;
  onDecideForm?: (itemId: string, status: Extract<ActionFormStatus, "approved" | "rejected">) => void;
  onNudgeUnread?: (itemId: string) => Promise<void> | void;
  decryptedText?: string | null;
  vaultLocked?: boolean;
  onUnlockVault?: () => void;
  onDelete: (itemId: string, mode?: "everyone" | "me") => void;
  onPreview: (item: ItemWithSender) => void;
  onCopied?: () => void;
}

function ChatMessageRowInner({
  item,
  currentUserId,
  currentUserName,
  currentUserRole = "staff",
  staffMembers = [],
  isDelivered = false,
  canSendText,
  canDelete,
  canPin,
  selectMode,
  isSelected,
  onToggleSelect,
  onReply,
  onForward,
  onTogglePin,
  onToggleReaction,
  onToggleAck,
  onVotePoll,
  onToggleStar,
  onOpenShareLink,
  onEditItem,
  onSetTask,
  onApproveItem,
  onDecideForm,
  onNudgeUnread,
  decryptedText,
  vaultLocked = false,
  onUnlockVault,
  onDelete,
  onPreview,
  onCopied,
}: ChatMessageRowProps) {
  const [copied, setCopied] = useState(false);
  const [receiptsExpanded, setReceiptsExpanded] = useState(false);
  const [acksExpanded, setAcksExpanded] = useState(false);
  const [pendingReaders, setPendingReaders] = useState<Array<{ userId: string; name: string }> | null>(null);
  const [nudging, setNudging] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(item.textContent || "");
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteMenu, setConfirmDeleteMenu] = useState(false);
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const isMine = item.senderUserId === currentUserId;
  const isSenderAdmin = item.senderRole === "admin";
  const fileUrl = `/api/files/${item.id}`;
  const downloadUrl = `/api/files/${item.id}?download=1`;
  const effectiveText = decryptedText !== undefined ? decryptedText : item.textContent;
  const viewOnceBurned = Boolean(
    item.viewOnce && !isMine && item.viewOnceOpenedBy?.includes(currentUserId)
  );
  const isScheduledFuture = Boolean(
    item.scheduledFor && new Date(item.scheduledFor).getTime() > Date.now()
  );
  const canEdit =
    !item.pendingOffline &&
    !item.poll &&
    !item.isEncrypted &&
    Boolean(item.textContent) &&
    Boolean(onEditItem) &&
    (currentUserRole === "admin" ||
      (isMine && Date.now() - new Date(item.createdAt).getTime() <= 15 * 60_000));

  const urls = useMemo(
    () => (effectiveText && !vaultLocked ? extractUrls(effectiveText) : []),
    [effectiveText, vaultLocked]
  );

  const loadPendingReaders = async () => {
    try {
      const res = await fetch(`/api/items/${item.id}/remind`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          pending?: Array<{ userId: string; name: string }>;
        };
        setPendingReaders(data.pending || []);
      }
    } catch {
      // Ignore
    }
  };

  const saveEdit = async () => {
    const clean = editDraft.trim();
    if (!clean || !onEditItem || savingEdit) return;
    setSavingEdit(true);
    try {
      await onEditItem(item.id, clean);
      setIsEditing(false);
    } finally {
      setSavingEdit(false);
    }
  };

  const nextTaskStatus = (cur: TaskStatus | null | undefined): TaskStatus => {
    if (!cur || cur === "pending") return "in_progress";
    if (cur === "in_progress") return "done";
    return "pending";
  };

  const superFire = item.reactions?.find((r) => r.reaction === "super_fire");
  const hasSuperFired = Boolean(superFire?.userIds.includes(currentUserId));
  const hasAnySuperFire = Boolean(superFire && superFire.count > 0);

  const receiptsList = item.receipts || [];
  const seenByNames = receiptsList.map((r) => r.userName);
  const downloadedByNames = receiptsList
    .filter((r) => Boolean(r.downloadedAt))
    .map((r) => r.userName);
  const seenCount = seenByNames.length;
  const downloadedCount = downloadedByNames.length;

  const acks = item.acks || [];
  const iAcked = acks.some((a) => a.userId === currentUserId);

  const totalVotes = item.poll
    ? item.poll.options.reduce((sum, o) => sum + o.voterIds.length, 0)
    : 0;

  const bubbleClass = isSenderAdmin
    ? `gold-admin-bubble ${isMine ? "rounded-tr-sm" : "rounded-tl-sm"}`
    : isMine
    ? "rounded-tr-sm bg-[#d9fdd3] text-slate-900 dark:bg-[#005c4b] dark:text-white"
    : "rounded-tl-sm bg-white text-slate-900 dark:bg-[#202c33] dark:text-slate-100";

  const handleCopy = async () => {
    if (!item.textContent) return;
    await navigator.clipboard.writeText(item.textContent);
    setCopied(true);
    onCopied?.();
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      id={`item-${item.id}`}
      className={`relative flex flex-col ${isMine ? "items-end" : "items-start"}`}
      onTouchStart={(e) => {
        if (!canSendText || item.pendingOffline) return;
        const t = e.touches[0];
        touchStartRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchMove={(e) => {
        if (!touchStartRef.current) return;
        const t = e.touches[0];
        const dx = t.clientX - touchStartRef.current.x;
        const dy = Math.abs(t.clientY - touchStartRef.current.y);
        if (dx > 12 && dy < 32) {
          setSwipeOffset(Math.min(64, dx));
        }
      }}
      onTouchEnd={() => {
        if (swipeOffset >= 44 && canSendText && !item.pendingOffline) {
          onReply(item);
        }
        touchStartRef.current = null;
        setSwipeOffset(0);
      }}
    >
      {swipeOffset > 14 && (
        <div
          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-[#00a884] p-1.5 text-white shadow-sm"
          style={{ opacity: Math.min(1, swipeOffset / 44) }}
        >
          <Reply className="h-3.5 w-3.5" />
        </div>
      )}
      <div
        style={
          swipeOffset > 0
            ? { transform: `translateX(${swipeOffset}px)`, transition: "none" }
            : { transition: "transform 160ms ease-out" }
        }
        className={`group relative max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-xs sm:max-w-[74%] ${bubbleClass} ${
          hasAnySuperFire ? "super-fire-bubble" : ""
        }`}
      >
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {selectMode && !item.pendingOffline && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => onToggleSelect(item.id, e.target.checked)}
                className="h-3.5 w-3.5 accent-[#00a884]"
                aria-label={`Select ${item.fileName || "message"}`}
              />
            )}
            {isSenderAdmin ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="aurora-name rounded-md bg-white/80 px-1.5 py-0.5 font-extrabold tracking-tight dark:bg-slate-950/85">
                  {item.senderName}
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-600 px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-amber-950 shadow-xs ring-1 ring-amber-800/30">
                  <Crown className="h-2.5 w-2.5" />
                  Admin
                </span>
              </span>
            ) : (
              !isMine && (
                <span className="truncate font-bold text-[#008069] dark:text-[#53bdeb]">
                  {item.senderName}
                </span>
              )
            )}
            {item.senderDeviceLabel && (
              <span className="truncate text-[10px] opacity-65">
                {item.senderDeviceLabel}
              </span>
            )}
            {item.pinnedAt && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-200">
                <Pin className="h-2.5 w-2.5" />
                Pinned
              </span>
            )}
            {item.forwardedFromName && (
              <span className="inline-flex items-center gap-0.5 text-[10px] italic opacity-75">
                <Forward className="h-2.5 w-2.5" />
                Forwarded ({item.forwardedFromName})
              </span>
            )}
            {isScheduledFuture && item.scheduledFor && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[9.5px] font-bold text-amber-800 dark:text-amber-200">
                <CalendarClock className="h-2.5 w-2.5" />
                Scheduled {new Date(item.scheduledFor).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            {item.approvedAt && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[9.5px] font-bold text-white shadow-2xs">
                <ShieldCheck className="h-2.5 w-2.5" />
                Approved{item.approvedByName ? ` · ${item.approvedByName}` : ""}
              </span>
            )}
            {item.viewOnce && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-600/90 px-2 py-0.5 text-[9.5px] font-bold text-white shadow-2xs">
                <EyeOff className="h-2.5 w-2.5" />
                Confidential · View Once
              </span>
            )}
            {item.isEncrypted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[9.5px] font-bold text-amber-300 shadow-2xs">
                <Lock className="h-2.5 w-2.5" />
                Vault E2EE
              </span>
            )}
          </div>
          {!item.pendingOffline && (
          <div className="flex items-center gap-0.5">
            {canSendText && (
              <button
                type="button"
                onClick={() => onReply(item)}
                className="rounded-md p-1 opacity-70 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                title="Reply / Quote"
                aria-label="Reply"
              >
                <Reply className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onForward(item)}
              className="rounded-md p-1 opacity-70 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
              title="Forward to another Room or Chat"
              aria-label="Forward"
            >
              <Forward className="h-3 w-3" />
            </button>
            {onSetTask && (
              <button
                type="button"
                onClick={() => setTaskMenuOpen((v) => !v)}
                className={`rounded-md p-1 transition hover:bg-black/10 dark:hover:bg-white/10 ${
                  item.taskStatus ? "text-emerald-700 opacity-100 dark:text-emerald-300" : "opacity-65 hover:opacity-100"
                }`}
                title="Assign Office Task / Follow-Up"
                aria-label="Assign Task"
              >
                <CheckSquare className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggleStar(item.id)}
              className={`rounded-md p-1 transition hover:bg-black/10 dark:hover:bg-white/10 ${
                item.starredByMe ? "text-amber-500 opacity-100" : "opacity-65 hover:opacity-100"
              }`}
              title={item.starredByMe ? "Remove Star" : "Save to Starred Vault"}
              aria-label="Star item"
            >
              <Star className={`h-3 w-3 ${item.starredByMe ? "fill-amber-400" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => onOpenShareLink(item)}
              className="rounded-md p-1 opacity-65 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
              title="Create expiring guest link"
              aria-label="Create Share Link"
            >
              <Share2 className="h-3 w-3" />
            </button>
            {canPin && (
              <button
                type="button"
                onClick={() => onTogglePin(item.id)}
                className={`rounded-md p-1 transition hover:bg-black/10 dark:hover:bg-white/10 ${
                  item.pinnedAt ? "text-amber-600 opacity-100" : "opacity-70 hover:opacity-100"
                }`}
                title={item.pinnedAt ? "Unpin message" : "Pin important circular"}
                aria-label={item.pinnedAt ? "Unpin message" : "Pin message"}
              >
                <Pin className="h-3 w-3" />
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setEditDraft(item.textContent || "");
                  setIsEditing((v) => !v);
                }}
                className="rounded-md p-1 opacity-65 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                title="Edit message (within 15 min)"
                aria-label="Edit message"
              >
                <Pencil className="h-3 w-3" />
              </button>
            )}
            {currentUserRole === "admin" && !item.approvedAt && item.itemType === "pdf" && onApproveItem && (
              <button
                type="button"
                onClick={() => onApproveItem(item.id)}
                className="rounded-md p-1 text-emerald-700 opacity-85 transition hover:bg-emerald-500/15 hover:opacity-100 dark:text-emerald-300"
                title="Approve & Stamp PDF"
                aria-label="Approve PDF"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
              </button>
            )}
            {item.textContent && (
              <button
                type="button"
                onClick={handleCopy}
                className="rounded-md px-1.5 py-0.5 text-[10px] font-medium opacity-75 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                title="Copy text"
              >
                {copied ? (
                  <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                    <Check className="h-3 w-3" /> Copied
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-0.5">
                    <Copy className="h-3 w-3" /> Copy
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmDeleteMenu((v) => !v)}
              className="rounded-md p-0.5 opacity-60 transition hover:bg-rose-500/15 hover:text-rose-600 hover:opacity-100 dark:hover:text-rose-400"
              title="Delete options"
              aria-label="Delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          )}
        </div>

        {confirmDeleteMenu && (
          <div className="mb-2 flex flex-wrap items-center justify-end gap-1.5 rounded-xl border border-rose-300/60 bg-rose-50/90 px-2.5 py-1.5 text-[11px] dark:border-rose-900/50 dark:bg-rose-950/50">
            <span className="mr-auto font-semibold text-rose-800 dark:text-rose-200">
              Delete?
            </span>
            <button
              type="button"
              onClick={() => {
                setConfirmDeleteMenu(false);
                onDelete(item.id, "me");
              }}
              className="rounded-lg bg-white px-2 py-0.5 font-semibold text-slate-700 shadow-2xs hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-100"
            >
              For Me
            </button>
            {canDelete && (
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteMenu(false);
                  onDelete(item.id, "everyone");
                }}
                className="rounded-lg bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500"
              >
                For Everyone
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmDeleteMenu(false)}
              className="px-1.5 py-0.5 text-slate-500 hover:text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
          </div>
        )}

        {taskMenuOpen && onSetTask && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-300/60 bg-emerald-50/90 px-2.5 py-1.5 text-[11px] dark:border-emerald-900/40 dark:bg-[#111b21]">
            <select
              defaultValue={item.taskAssigneeId || ""}
              onChange={(e) => {
                onSetTask(item.id, e.target.value || null, item.taskStatus || "pending");
                setTaskMenuOpen(false);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-[#202c33] dark:text-white"
            >
              <option value="">Assign office staff...</option>
              {staffMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            {(["pending", "in_progress", "done"] as TaskStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  onSetTask(item.id, item.taskAssigneeId || currentUserId, st);
                  setTaskMenuOpen(false);
                }}
                className={`rounded-lg px-2 py-0.5 font-semibold capitalize ${
                  item.taskStatus === st
                    ? "bg-[#00a884] text-white"
                    : "bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                }`}
              >
                {st.replace("_", " ")}
              </button>
            ))}
          </div>
        )}

        {item.replyTo && (
          <button
            type="button"
            onClick={() => {
              document
                .getElementById(`item-${item.replyTo!.id}`)
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
            className="mb-1.5 block w-full rounded-lg border-l-4 border-[#00a884] bg-black/5 px-2.5 py-1.5 text-left text-[11px] hover:bg-black/10 dark:bg-black/25"
          >
            <div className="font-bold opacity-90">{item.replyTo.senderName}</div>
            <div className="truncate opacity-75">
              {item.replyTo.preview || "Attachment"}
            </div>
          </button>
        )}

        {item.itemType === "image" && item.storageKey && (
          <div className="mb-1.5">
            <button
              type="button"
              onClick={() => onPreview(item)}
              className="block overflow-hidden rounded-xl bg-black/5"
            >
              <img
                src={fileUrl}
                alt={item.fileName || "Shared photo"}
                loading="lazy"
                decoding="async"
                className="max-h-72 w-auto object-contain"
              />
            </button>
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] opacity-75">
              <span className="inline-flex items-center gap-1 truncate">
                <ImageIcon className="h-3 w-3" />
                {item.fileName} · {formatBytes(item.fileSize)}
              </span>
              <a href={downloadUrl} className="font-semibold hover:underline">
                Save
              </a>
            </div>
          </div>
        )}

        {item.itemType === "video" && item.storageKey && (
          <div className="mb-1.5">
            <video
              src={fileUrl}
              controls
              preload="metadata"
              playsInline
              className="max-h-72 w-full rounded-xl bg-black"
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] opacity-75">
              <span className="inline-flex items-center gap-1 truncate">
                <Film className="h-3 w-3" />
                {item.fileName} · {formatBytes(item.fileSize)}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPreview(item)}
                  className="font-semibold hover:underline"
                >
                  Expand
                </button>
                <a href={downloadUrl} className="font-semibold hover:underline">
                  Save
                </a>
              </div>
            </div>
          </div>
        )}

        {item.itemType === "audio" && item.storageKey && (
          <VoiceNotePlayer
            fileUrl={fileUrl}
            downloadUrl={downloadUrl}
            fileName={item.fileName}
          />
        )}

        {(item.itemType === "pdf" || item.itemType === "file") && item.storageKey && (
          <div className="mb-1.5 flex items-center justify-between gap-3 rounded-xl bg-black/5 p-2.5 dark:bg-black/25">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  item.itemType === "pdf"
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    : "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                }`}
              >
                {item.itemType === "pdf" ? (
                  <FileText className="h-4 w-4" />
                ) : (
                  <FileIcon className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">
                  {item.fileName}
                </div>
                <div className="text-[10px] opacity-70">
                  {formatBytes(item.fileSize)}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {viewOnceBurned ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  <EyeOff className="h-3 w-3" />
                  Opened · Expired
                </span>
              ) : (
                <>
                  {(item.itemType === "pdf" ||
                    /\.(pdf|xlsx|csv|tsv|txt|log|json)$/i.test(item.fileName || "") ||
                    Boolean(item.mimeType?.startsWith("text/")) ||
                    Boolean(item.mimeType?.includes("spreadsheetml")) ||
                    Boolean(item.mimeType?.includes("csv"))) && (
                    <button
                      type="button"
                      onClick={() => onPreview(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-white dark:bg-white/10 dark:text-white"
                    >
                      <Eye className="h-3 w-3" />
                      View
                    </button>
                  )}
                  <a
                    href={downloadUrl}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#00a884] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#008f6f]"
                  >
                    <Download className="h-3 w-3" />
                    Get
                  </a>
                </>
              )}
            </div>
          </div>
        )}

        {isEditing ? (
          <div className="space-y-1.5">
            <textarea
              rows={2}
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              className="w-full rounded-xl border border-[#00a884]/60 bg-white/90 px-2.5 py-1.5 text-[13px] text-slate-900 outline-none dark:bg-[#111b21] dark:text-white"
            />
            <div className="flex justify-end gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="rounded-lg bg-black/10 px-2.5 py-1 font-medium dark:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit || !editDraft.trim()}
                onClick={saveEdit}
                className="rounded-lg bg-[#00a884] px-2.5 py-1 font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
              >
                {savingEdit ? "Saving..." : "Save Edit"}
              </button>
            </div>
          </div>
        ) : vaultLocked ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
              <KeyRound className="h-4 w-4 shrink-0 text-amber-500" />
              <span>Encrypted Vault Message — Enter Room Passphrase to read</span>
            </div>
            {onUnlockVault && (
              <button
                type="button"
                onClick={onUnlockVault}
                className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-400"
              >
                Unlock
              </button>
            )}
          </div>
        ) : item.formType && item.formData ? (
          <div className="my-1 space-y-2 rounded-xl border border-indigo-200/80 bg-white/85 p-3 text-xs shadow-2xs dark:border-indigo-900/50 dark:bg-black/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300">
                <ClipboardList className="h-4 w-4" />
                {item.formType === "leave"
                  ? "Leave Application"
                  : item.formType === "gate_pass"
                  ? "Early-Exit Gate Pass"
                  : "IT / Maintenance Ticket"}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  item.formStatus === "approved"
                    ? "bg-emerald-600 text-white"
                    : item.formStatus === "rejected"
                    ? "bg-rose-600 text-white"
                    : "bg-amber-400/30 text-amber-900 dark:text-amber-200"
                }`}
              >
                {item.formStatus || "pending"}
                {item.formDecidedByName ? ` · ${item.formDecidedByName}` : ""}
              </span>
            </div>
            <div className="space-y-1 text-[11.5px]">
              {Object.entries(item.formData).map(([k, v]) => (
                <div key={k} className="flex gap-1.5">
                  <span className="font-semibold opacity-75">{k}:</span>
                  <span className="font-medium">{v}</span>
                </div>
              ))}
            </div>
            {currentUserRole === "admin" && item.formStatus === "pending" && onDecideForm && (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onDecideForm(item.id, "approved")}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onDecideForm(item.id, "rejected")}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-500"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Decline
                </button>
              </div>
            )}
          </div>
        ) : (
          effectiveText && (
            <div>
              <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
                {renderMentionText(effectiveText, currentUserName)}
              </p>
              <LinkPreviewChips urls={urls} />
            </div>
          )
        )}

        {item.taskStatus && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onSetTask?.(
                  item.id,
                  item.taskAssigneeId || currentUserId,
                  nextTaskStatus(item.taskStatus)
                )
              }
              title="Tap to cycle task status"
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                item.taskStatus === "done"
                  ? "bg-emerald-600 text-white"
                  : item.taskStatus === "in_progress"
                  ? "bg-amber-500 text-amber-950"
                  : "border border-slate-300 bg-white/80 text-slate-800 dark:border-slate-600 dark:bg-black/25 dark:text-slate-100"
              }`}
            >
              <CheckSquare className="h-3 w-3" />
              <span>
                Task{item.taskAssigneeName ? `: ${item.taskAssigneeName}` : ""} ·{" "}
                {item.taskStatus === "in_progress"
                  ? "In Progress"
                  : item.taskStatus === "done"
                  ? "Done ✓"
                  : "Pending"}
              </span>
            </button>
          </div>
        )}

        {/* Interactive Poll Options */}
        {item.poll && (
          <div className="mt-2 space-y-1.5 rounded-xl bg-black/5 p-2.5 dark:bg-black/25">
            {item.poll.options.map((opt) => {
              const count = opt.voterIds.length;
              const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
              const voted = opt.voterIds.includes(currentUserId);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onVotePoll(item.id, opt.id)}
                  className={`relative block w-full overflow-hidden rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                    voted
                      ? "border-[#00a884] bg-[#00a884]/15 font-bold"
                      : "border-black/10 bg-white/70 hover:bg-white dark:border-white/10 dark:bg-black/20"
                  }`}
                >
                  <div
                    className="pointer-events-none absolute inset-y-0 left-0 bg-[#00a884]/20 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                  <div className="relative flex items-center justify-between gap-2">
                    <span className="truncate">{opt.text}</span>
                    <span className="shrink-0 text-[10.5px] font-semibold">
                      {count} ({pct}%)
                    </span>
                  </div>
                </button>
              );
            })}
            <div className="text-[10px] opacity-65">
              {totalVotes} total vote{totalVotes === 1 ? "" : "s"}
            </div>
          </div>
        )}

        {/* One-Tap Notice Read Acknowledgement */}
        {(item.allowAck || acks.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleAck(item.id)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                iAcked
                  ? "bg-emerald-600 text-white shadow-2xs"
                  : "border border-emerald-600/40 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-200"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {iAcked ? "Read Confirmed" : "Confirm Read ✓"}
            </button>
            {acks.length > 0 && (
              <button
                type="button"
                onClick={() => setAcksExpanded((v) => !v)}
                className="text-[10.5px] font-semibold underline-offset-2 hover:underline opacity-80"
              >
                {acks.length} confirmed
              </button>
            )}
          </div>
        )}

        {acksExpanded && acks.length > 0 && (
          <div className="mt-1 rounded-lg bg-black/5 px-2.5 py-1 text-[10.5px] dark:bg-black/25">
            Confirmed by: {acks.map((a) => a.userName).join(", ")}
          </div>
        )}

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onToggleReaction(item.id, "super_fire")}
              title={
                superFire?.userNames.length
                  ? `Super Fire by: ${superFire.userNames.join(", ")}`
                  : "React Super Fire"
              }
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                hasSuperFired
                  ? "bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 text-white shadow-xs"
                  : hasAnySuperFire
                  ? "bg-orange-500/15 text-orange-700 hover:bg-orange-500/25 dark:bg-orange-500/25 dark:text-orange-200"
                  : "bg-black/5 opacity-75 hover:bg-orange-500/15 hover:text-orange-600 hover:opacity-100 dark:bg-white/10"
              }`}
            >
              <Flame
                className={`h-3.5 w-3.5 ${
                  hasAnySuperFire ? "fire-flame-icon text-orange-300" : ""
                }`}
              />
              <span>Super Fire</span>
              {hasAnySuperFire && (
                <span className="ml-0.5 rounded-full bg-black/20 px-1.5 text-[10px]">
                  {superFire!.count}
                </span>
              )}
            </button>

            {superFire && superFire.userNames.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {superFire.userNames.slice(0, 5).map((rName, idx) => (
                  <span
                    key={`${rName}-${idx}`}
                    className="inline-flex items-center gap-0.5 rounded-full border border-orange-400/50 bg-gradient-to-r from-orange-500/20 to-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:text-orange-200"
                  >
                    <span aria-hidden="true">🔥</span>
                    {rName}
                  </span>
                ))}
                {superFire.userNames.length > 5 && (
                  <span
                    title={superFire.userNames.join(", ")}
                    className="rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 dark:text-orange-200"
                  >
                    +{superFire.userNames.length - 5}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[10px] opacity-75">
            {(seenCount > 0 || downloadedCount > 0 || (item.scopeType !== "personal" && (isMine || currentUserRole === "admin"))) && (
              <button
                type="button"
                onClick={() => {
                  const next = !receiptsExpanded;
                  setReceiptsExpanded(next);
                  if (next && item.scopeType !== "personal") {
                    loadPendingReaders();
                  }
                }}
                className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium hover:bg-black/10 dark:hover:bg-white/10"
                title="View Seen, Downloaded & Pending Readers"
              >
                <Eye className="h-3 w-3" />
                {seenCount}
                {Boolean(item.storageKey) && (
                  <>
                    <span>·</span>
                    <Download className="h-3 w-3" />
                    {downloadedCount}
                  </>
                )}
              </button>
            )}
            {item.editedAt && <span className="italic opacity-75">edited</span>}
            <span>
              {new Date(item.createdAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
            {isMine && (
              item.pendingOffline ? (
                <Clock className="h-3.5 w-3.5 opacity-65" aria-label="Queued offline" />
              ) : seenCount > 0 ? (
                <CheckCheck
                  className={`h-3.5 w-3.5 ${
                    isSenderAdmin ? "text-[#0369a1]" : "text-[#027eb5] dark:text-[#53bdeb]"
                  }`}
                  aria-label="Seen (Double Blue Tick)"
                />
              ) : isDelivered ? (
                <CheckCheck
                  className="h-3.5 w-3.5 opacity-60"
                  aria-label="Delivered (Double Grey Tick)"
                />
              ) : (
                <Check className="h-3.5 w-3.5 opacity-60" aria-label="Sent (Single Tick)" />
              )
            )}
          </div>
        </div>

        {receiptsExpanded && (
          <div className="mt-1.5 space-y-1 rounded-lg bg-black/5 px-2.5 py-1.5 text-[10.5px] dark:bg-black/25">
            <div>
              <span className="font-semibold">Viewed ({seenCount}):</span>{" "}
              {seenByNames.length > 0
                ? seenByNames.join(", ")
                : "No other viewers yet"}
            </div>
            {Boolean(item.storageKey) && (
              <div>
                <span className="font-semibold">Downloaded ({downloadedCount}):</span>{" "}
                {downloadedByNames.length > 0
                  ? downloadedByNames.join(", ")
                  : "None yet"}
              </div>
            )}
            {pendingReaders && pendingReaders.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-1 dark:border-white/10">
                <div className="text-rose-700 dark:text-rose-300">
                  <span className="font-semibold">Not Read Yet ({pendingReaders.length}):</span>{" "}
                  {pendingReaders.map((p) => p.name).join(", ")}
                </div>
                {(isMine || currentUserRole === "admin") && onNudgeUnread && (
                  <button
                    type="button"
                    disabled={nudging}
                    onClick={async () => {
                      setNudging(true);
                      try {
                        await onNudgeUnread(item.id);
                      } finally {
                        setNudging(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    <BellRing className="h-3 w-3" />
                    {nudging ? "Pinging..." : "Nudge Unread"}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const ChatMessageRow = memo(ChatMessageRowInner);
