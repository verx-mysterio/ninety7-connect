"use client";

import { Check, Copy, Link2, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ItemWithSender } from "@/lib/types";

interface ShareLinkModalProps {
  item: ItemWithSender | null;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function ShareLinkModal({ item, onClose, onNotify }: ShareLinkModalProps) {
  const [hours, setHours] = useState(24);
  const [passcode, setPasscode] = useState("");
  const [creating, setCreating] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setShareUrl(null);
    setCopied(false);
    setHours(24);
    setPasscode("");
  }, [item?.id]);

  if (!item) return null;

  const generateLink = async () => {
    setCreating(true);
    try {
      const res = await fetch(`/api/items/${item.id}/share-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expiresInHours: hours,
          passcode: passcode.trim() || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { link: { token: string } };
        const full = `${window.location.origin}/share/${data.link.token}`;
        setShareUrl(full);
      }
    } finally {
      setCreating(false);
    }
  };

  const copyLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    onNotify?.("Guest share link copied");
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="h-5 w-5 text-[#00a884]" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Create Expiring Guest Share Link
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-slate-500 dark:text-[#8696a0]">
          Share <strong>{item.fileName || "this message"}</strong> safely with a parent or vendor without giving them workspace access.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Link Validity
            </label>
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
            >
              <option value={24}>24 Hours</option>
              <option value={72}>3 Days (72 Hours)</option>
              <option value={168}>7 Days</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Optional 4-Digit Passcode Lock
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Leave blank for open link, or e.g. 4820"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
            />
          </div>

          {!shareUrl ? (
            <button
              type="button"
              disabled={creating}
              onClick={generateLink}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00a884] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Generate Temporary Link
            </button>
          ) : (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-[#111b21]">
              {passcode.trim() && (
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  Passcode Lock Active: <span className="font-mono">{passcode.trim()}</span>
                </div>
              )}
              <div className="break-all font-mono text-[11px] text-slate-700 dark:text-slate-200">
                {shareUrl}
              </div>
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#00a884] px-3 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied!" : "Copy Share Link"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
