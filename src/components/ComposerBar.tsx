"use client";

import {
  BarChart3,
  CalendarClock,
  Camera,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  ClipboardPaste,
  EyeOff,
  FileText,
  FolderUp,
  Loader2,
  Lock,
  Megaphone,
  Menu,
  Mic,
  Paperclip,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { compressImageIfNeeded } from "@/lib/image-compress";
import type { BootstrapPayload, ItemWithSender } from "@/lib/types";

interface ComposerBarProps {
  channelTitle: string;
  userId: string;
  roleName: string;
  staff: BootstrapPayload["staff"];
  isDmBlocked: boolean;
  isAnnouncementBlocked: boolean;
  canSendText: boolean;
  canUploadFiles: boolean;
  sending: boolean;
  uploadStatus: string | null;
  uploadProgress?: number | null;
  replyingTo: ItemWithSender | null;
  showMobileBottomNavPadding: boolean;
  onCancelReply: () => void;
  onSendText: (
    text: string,
    replyToItemId?: string,
    allowAck?: boolean,
    opts?: { scheduledFor?: string | null; taskAssigneeId?: string | null; viewOnce?: boolean }
  ) => Promise<boolean>;
  onUploadFiles: (
    files: File[],
    opts?: { scheduledFor?: string | null; taskAssigneeId?: string | null; viewOnce?: boolean }
  ) => Promise<void>;
  onOpenScanModal: () => void;
  onOpenPollModal: () => void;
  onOpenTemplatesModal?: (mode: "templates" | "forms") => void;
  injectedTemplateText?: string | null;
  onClearInjectedTemplate?: () => void;
  isVaultRoom?: boolean;
  onTyping: () => void;
  onError: (msg: string) => void;
}

export function ComposerBar({
  channelTitle,
  userId,
  roleName,
  staff,
  isDmBlocked,
  isAnnouncementBlocked,
  canSendText,
  canUploadFiles,
  sending,
  uploadStatus,
  uploadProgress,
  replyingTo,
  showMobileBottomNavPadding,
  onCancelReply,
  onSendText,
  onUploadFiles,
  onOpenScanModal,
  onOpenPollModal,
  onOpenTemplatesModal,
  injectedTemplateText,
  onClearInjectedTemplate,
  isVaultRoom = false,
  onTyping,
  onError,
}: ComposerBarProps) {
  const [composerText, setComposerText] = useState("");
  const [allowAck, setAllowAck] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [compressPhotos, setCompressPhotos] = useState(true);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const [taskAssigneeId, setTaskAssigneeId] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceCancelRef = useRef(false);
  const lastTypingSentRef = useRef(0);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute("webkitdirectory", "");
      folderInputRef.current.setAttribute("directory", "");
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (injectedTemplateText) {
      setComposerText(injectedTemplateText);
      onClearInjectedTemplate?.();
    }
  }, [injectedTemplateText, onClearInjectedTemplate]);

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        voiceCancelRef.current = true;
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const mentionMatch = composerText.match(/(?:^|\s)@([A-Za-z0-9_.\- ]*)$/);
  const mentionSuggestions = useMemo(() => {
    if (!mentionMatch) return [];
    const query = mentionMatch[1].trim().toLowerCase();
    const pool = [
      { id: "all", label: "all", subtitle: "Notify everyone here" },
      ...staff
        .filter((s) => s.status === "active" && s.id !== userId)
        .map((s) => ({ id: s.id, label: s.name, subtitle: s.roleName })),
    ];
    return pool
      .filter((entry) => entry.label.toLowerCase().includes(query))
      .slice(0, 6);
  }, [mentionMatch, staff, userId]);

  const insertMention = (label: string) => {
    setComposerText((prev) =>
      prev.replace(/(^|\s)@([A-Za-z0-9_.\- ]*)$/, `$1@${label} `)
    );
  };

  const currentOpts = () => ({
    scheduledFor: scheduleOpen && scheduledFor ? new Date(scheduledFor).toISOString() : null,
    taskAssigneeId: taskAssigneeId || null,
    viewOnce,
  });

  const prepareAndUpload = async (rawFiles: File[]) => {
    const processed = await Promise.all(
      rawFiles.map((f) => compressImageIfNeeded(f, compressPhotos))
    );
    await onUploadFiles(processed, currentOpts());
    setScheduledFor("");
    setScheduleOpen(false);
    setTaskAssigneeId("");
    setTaskMenuOpen(false);
    setViewOnce(false);
  };

  const handleSubmit = async () => {
    const trimmed = composerText.trim();
    if (!trimmed || sending || !canSendText) return;
    const ok = await onSendText(trimmed, replyingTo?.id, allowAck, currentOpts());
    if (ok) {
      setComposerText("");
      setAllowAck(false);
      setViewOnce(false);
      setScheduledFor("");
      setScheduleOpen(false);
      setTaskAssigneeId("");
      setTaskMenuOpen(false);
    }
  };

  const handlePasteEvent = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboardItems = Array.from(e.clipboardData?.items || []);
    const pastedFiles: File[] = [];
    for (const item of clipboardItems) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) {
          const ext = f.type.split("/")[1] || "png";
          const named =
            f.name && f.name !== "image.png"
              ? f
              : new File([f], `clipboard-${Date.now()}.${ext}`, {
                  type: f.type || "image/png",
                });
          pastedFiles.push(named);
        }
      }
    }
    if (pastedFiles.length > 0 && canUploadFiles) {
      e.preventDefault();
      await prepareAndUpload(pastedFiles);
    }
  };

  const handleQuickPasteButton = async () => {
    try {
      if (navigator.clipboard?.read && canUploadFiles) {
        const clipItems = await navigator.clipboard.read();
        for (const ci of clipItems) {
          const imgType = ci.types.find((t) => t.startsWith("image/"));
          if (imgType) {
            const blob = await ci.getType(imgType);
            const ext = imgType.split("/")[1] || "png";
            const file = new File([blob], `clipboard-${Date.now()}.${ext}`, {
              type: imgType,
            });
            await prepareAndUpload([file]);
            return;
          }
        }
      }
      const text = await navigator.clipboard.readText();
      if (text) {
        setComposerText((prev) => (prev ? `${prev}\n${text}` : text));
      }
    } catch {
      onError("Clipboard access blocked by browser — press Ctrl+V inside the text box.");
    }
  };

  const startVoiceRecording = async () => {
    if (recordingVoice || !canUploadFiles) return;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      onError("Voice recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      voiceCancelRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (voiceTimerRef.current) {
          clearInterval(voiceTimerRef.current);
          voiceTimerRef.current = null;
        }
        setRecordingVoice(false);
        const canceled = voiceCancelRef.current;
        setVoiceSeconds(0);
        if (canceled || voiceChunksRef.current.length === 0) return;
        const mimeType = recorder.mimeType || "audio/webm";
        const ext = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(voiceChunksRef.current, { type: mimeType });
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mimeType });
        await onUploadFiles([file]);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
      setVoiceSeconds(0);
      voiceTimerRef.current = setInterval(() => {
        setVoiceSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onError("Microphone permission denied.");
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    voiceCancelRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  return (
    <footer
      className={`border-t border-slate-200 bg-[#f0f2f5] px-3 py-2.5 dark:border-slate-800 dark:bg-[#202c33] sm:px-5 ${
        showMobileBottomNavPadding ? "pb-20 md:pb-2.5" : ""
      }`}
    >
      <div className="mx-auto max-w-4xl">
        {isAnnouncementBlocked ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <Megaphone className="h-4 w-4" />
            Announcement-Only Room: only Admins can post circulars here.
          </div>
        ) : isDmBlocked || (!canSendText && !canUploadFiles) ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-xs text-slate-500 dark:bg-[#111b21] dark:text-[#8696a0]">
            <Lock className="h-4 w-4" />
            {isDmBlocked
              ? "Direct messaging is disabled for your current role."
              : `Read-only mode (${roleName}): you can view and download items here.`}
          </div>
        ) : (
          <>
            {uploadStatus && (
              <div className="mb-2 space-y-1.5 rounded-xl bg-white px-3 py-2 text-xs font-medium text-[#008069] shadow-2xs dark:bg-[#111b21] dark:text-[#00a884]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {uploadStatus}
                  </span>
                  {typeof uploadProgress === "number" && (
                    <span className="font-mono text-[11px] font-bold">{uploadProgress}%</span>
                  )}
                </div>
                {typeof uploadProgress === "number" && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950/60">
                    <div
                      className="h-full rounded-full bg-[#00a884] transition-all duration-150"
                      style={{ width: `${Math.min(100, Math.max(4, uploadProgress))}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {(scheduleOpen || taskMenuOpen) && (
              <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111b21]">
                {scheduleOpen && (
                  <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                    <CalendarClock className="h-3.5 w-3.5 text-amber-500" />
                    <span>Schedule:</span>
                    <input
                      type="datetime-local"
                      value={scheduledFor}
                      onChange={(e) => setScheduledFor(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-[#202c33] dark:text-white"
                    />
                  </label>
                )}
                {taskMenuOpen && (
                  <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                    <CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Assign Task:</span>
                    <select
                      value={taskAssigneeId}
                      onChange={(e) => setTaskAssigneeId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-[#202c33] dark:text-white"
                    >
                      <option value="">None</option>
                      {staff
                        .filter((s) => s.status !== "revoked")
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            {replyingTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border-l-4 border-[#00a884] bg-white px-3 py-2 text-xs shadow-2xs dark:bg-[#111b21]">
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[#008069] dark:text-[#00a884]">
                    Replying to {replyingTo.senderName}
                  </div>
                  <div className="truncate text-slate-600 dark:text-slate-300">
                    {replyingTo.fileName || replyingTo.textContent || "Message"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCancelReply}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Cancel reply"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {mentionSuggestions.length > 0 && canSendText && (
              <div className="mb-2 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-700 dark:bg-[#111b21]">
                {mentionSuggestions.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => insertMention(m.label)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#f0f2f5] px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-[#00a884] hover:text-white dark:bg-[#202c33] dark:text-slate-100"
                  >
                    <span>@{m.label}</span>
                    <span className="text-[10px] opacity-65">{m.subtitle}</span>
                  </button>
                ))}
              </div>
            )}

            {recordingVoice ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-2.5 shadow-2xs dark:bg-[#2a3942]">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
                  Recording Voice Note ·{" "}
                  {`${Math.floor(voiceSeconds / 60)}:${String(voiceSeconds % 60).padStart(2, "0")}`}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => stopVoiceRecording(true)}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => stopVoiceRecording(false)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#00a884] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#008f6f]"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    Send Voice
                  </button>
                </div>
              </div>
            ) : (
              <div ref={menuRef} className="relative space-y-1.5">
                {canUploadFiles && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={async (e) => {
                        const list = Array.from(e.target.files || []);
                        e.target.value = "";
                        await prepareAndUpload(list);
                      }}
                    />
                    <input
                      ref={folderInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={async (e) => {
                        const list = Array.from(e.target.files || []);
                        e.target.value = "";
                        await prepareAndUpload(list);
                      }}
                    />
                  </>
                )}

                {/* Active options pill strip (only shown if a special mode is enabled) */}
                {(allowAck ||
                  viewOnce ||
                  (scheduleOpen && Boolean(scheduledFor)) ||
                  Boolean(taskAssigneeId) ||
                  isVaultRoom ||
                  !compressPhotos) && (
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    {isVaultRoom && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-300">
                        <Lock className="h-3 w-3" />
                        AES-256 Vault
                      </span>
                    )}
                    {viewOnce && (
                      <button
                        type="button"
                        onClick={() => setViewOnce(false)}
                        className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10.5px] font-semibold text-white"
                      >
                        <EyeOff className="h-3 w-3" />
                        View Once ×
                      </button>
                    )}
                    {allowAck && (
                      <button
                        type="button"
                        onClick={() => setAllowAck(false)}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10.5px] font-semibold text-white"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Ack ×
                      </button>
                    )}
                    {!compressPhotos && (
                      <button
                        type="button"
                        onClick={() => setCompressPhotos(true)}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[10.5px] font-semibold text-white"
                      >
                        <Sparkles className="h-3 w-3" />
                        HD ×
                      </button>
                    )}
                    {scheduleOpen && scheduledFor && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
                        <CalendarClock className="h-3 w-3" />
                        Scheduled
                      </span>
                    )}
                    {taskAssigneeId && (
                      <button
                        type="button"
                        onClick={() => setTaskAssigneeId("")}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10.5px] font-semibold text-white"
                      >
                        <CheckSquare className="h-3 w-3" />
                        Task ×
                      </button>
                    )}
                  </div>
                )}

                {/* Hamburger Popover Menu */}
                {menuOpen && (
                  <div
                    role="menu"
                    aria-label="Composer options"
                    className="absolute right-0 bottom-full z-40 mb-2 w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-[#111b21]"
                  >
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-[#8696a0]">
                        Tools &amp; Attachments
                      </span>
                      <button
                        type="button"
                        onClick={() => setMenuOpen(false)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        aria-label="Close menu"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {canUploadFiles && (
                        <>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setMenuOpen(false);
                              fileInputRef.current?.click();
                            }}
                            className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            title="Attach Photos, Videos, PDFs, or Files"
                            aria-label="Attach files"
                          >
                            <Paperclip className="h-4 w-4 text-[#00a884]" />
                            <span>Files</span>
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setMenuOpen(false);
                              onOpenScanModal();
                            }}
                            className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            title="Scan pages to PDF"
                            aria-label="Scan to PDF"
                          >
                            <Camera className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                            <span>Scan PDF</span>
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setMenuOpen(false);
                              folderInputRef.current?.click();
                            }}
                            className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            title="Upload an entire Folder"
                            aria-label="Upload folder"
                          >
                            <FolderUp className="h-4 w-4 text-amber-500" />
                            <span>Folder</span>
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setMenuOpen(false);
                              startVoiceRecording();
                            }}
                            className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            title="Record Voice Note"
                            aria-label="Record voice note"
                          >
                            <Mic className="h-4 w-4 text-rose-500" />
                            <span>Voice Mic</span>
                          </button>
                        </>
                      )}

                      {canSendText && (
                        <>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setMenuOpen(false);
                              void handleQuickPasteButton();
                            }}
                            className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            title="Paste clipboard text or image"
                            aria-label="Paste from clipboard"
                          >
                            <ClipboardPaste className="h-4 w-4 text-sky-500" />
                            <span>Paste</span>
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => {
                              setMenuOpen(false);
                              onOpenPollModal();
                            }}
                            className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            title="Create Quick Staff Poll"
                            aria-label="Create Poll"
                          >
                            <BarChart3 className="h-4 w-4 text-violet-500" />
                            <span>Poll</span>
                          </button>
                          {onOpenTemplatesModal && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpen(false);
                                  onOpenTemplatesModal("templates");
                                }}
                                className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#d1d7db]"
                                title="Insert Circular Notice Template"
                                aria-label="Circular Templates"
                              >
                                <FileText className="h-4 w-4 text-sky-600" />
                                <span>Templates</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpen(false);
                                  onOpenTemplatesModal("forms");
                                }}
                                className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 px-2 py-2.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#d1d7db]"
                                title="Send Leave Request, Gate Pass, or Repair Ticket"
                                aria-label="Quick Action Forms"
                              >
                                <ClipboardList className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                                <span>Forms</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setViewOnce((v) => !v)}
                            className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium transition ${
                              viewOnce
                                ? "bg-rose-600 text-white"
                                : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            }`}
                            title="Confidential View-Once file protection + preview watermark"
                            aria-label="Confidential View Once"
                          >
                            <EyeOff className="h-4 w-4" />
                            <span>View Once</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllowAck((v) => !v)}
                            className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium transition ${
                              allowAck
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            }`}
                            title="Ask staff to click 'Confirm Read' on this message"
                            aria-label="Require Read Confirmation"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>Ack</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setScheduleOpen((v) => !v);
                              setMenuOpen(false);
                            }}
                            className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium transition ${
                              scheduleOpen && scheduledFor
                                ? "bg-amber-500 text-white"
                                : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            }`}
                            title="Schedule circular for future delivery"
                            aria-label="Schedule message"
                          >
                            <CalendarClock className="h-4 w-4 text-amber-500" />
                            <span>Schedule</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTaskMenuOpen((v) => !v);
                              setMenuOpen(false);
                            }}
                            className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium transition ${
                              taskAssigneeId
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#d1d7db]"
                            }`}
                            title="Assign this message/file as an office follow-up task"
                            aria-label="Assign task"
                          >
                            <CheckSquare className="h-4 w-4 text-emerald-600" />
                            <span>Task</span>
                          </button>
                        </>
                      )}

                      {canUploadFiles && (
                        <button
                          type="button"
                          onClick={() => setCompressPhotos((v) => !v)}
                          className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-medium transition ${
                            !compressPhotos
                              ? "bg-amber-500 text-white"
                              : "bg-slate-50 text-[#008069] hover:bg-slate-100 dark:bg-[#202c33] dark:text-[#00a884]"
                          }`}
                          title={
                            compressPhotos
                              ? "Fast Compression ON (saves 10x free storage) — click for HD Original"
                              : "HD Original ON (full photo size)"
                          }
                        >
                          <Sparkles className="h-4 w-4" />
                          <span>{compressPhotos ? "Fast Save" : "HD"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-end gap-2">
                  {canSendText && (
                    <div className="min-w-0 flex-1 rounded-2xl bg-white px-4 py-2 shadow-2xs dark:bg-[#2a3942]">
                      <textarea
                        rows={1}
                        value={composerText}
                        onChange={(e) => {
                          setComposerText(e.target.value);
                          const now = Date.now();
                          if (now - lastTypingSentRef.current > 2500) {
                            lastTypingSentRef.current = now;
                            onTyping();
                          }
                        }}
                        onPaste={handlePasteEvent}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleSubmit();
                          }
                        }}
                        placeholder="Type Message ..."
                        className="max-h-28 w-full resize-none bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
                      />
                    </div>
                  )}

                  {(canUploadFiles || canSendText) && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => setMenuOpen((v) => !v)}
                      aria-expanded={menuOpen}
                      className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-2xs transition disabled:opacity-50 ${
                        menuOpen
                          ? "bg-[#00a884] text-white"
                          : "bg-white text-slate-600 hover:bg-slate-100 dark:bg-[#2a3942] dark:text-[#aebac1]"
                      }`}
                      title="Open tools menu (Files, Scan PDF, Voice Mic, Poll, Templates, View Once)"
                      aria-label="Open tools menu"
                    >
                      {menuOpen ? <X className="h-4.5 w-4.5" /> : <Menu className="h-4.5 w-4.5" />}
                      {!menuOpen && (allowAck || viewOnce || Boolean(taskAssigneeId) || Boolean(scheduledFor)) && (
                        <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500" />
                      )}
                    </button>
                  )}

                  {canSendText && (
                    <button
                      type="button"
                      disabled={sending || !composerText.trim()}
                      onClick={handleSubmit}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white shadow-sm transition hover:bg-[#008f6f] disabled:opacity-40"
                      aria-label="Send message"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </footer>
  );
}
