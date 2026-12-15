"use client";

import { KeyRound, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";

interface VaultPassphraseModalProps {
  open: boolean;
  roomTitle: string;
  currentPassphrase: string;
  onClose: () => void;
  onSavePassphrase: (passphrase: string) => void;
}

export function VaultPassphraseModal({
  open,
  roomTitle,
  currentPassphrase,
  onClose,
  onSavePassphrase,
}: VaultPassphraseModalProps) {
  const [pass, setPass] = useState(currentPassphrase);

  useEffect(() => {
    if (open) setPass(currentPassphrase);
  }, [open, currentPassphrase]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-amber-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Vault Room Key · {roomTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs text-slate-500 dark:text-[#8696a0]">
          Messages sent in this encrypted vault room are encrypted with AES-256-GCM right inside your browser. Only staff with this passphrase can read them.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSavePassphrase(pass.trim());
            onClose();
          }}
          className="mt-4 space-y-3"
        >
          <input
            type="password"
            autoFocus
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="Enter shared room secret passphrase"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
          />
          <div className="flex items-center gap-2">
            {currentPassphrase && (
              <button
                type="button"
                onClick={() => {
                  onSavePassphrase("");
                  onClose();
                }}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
              >
                Lock Vault
              </button>
            )}
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
            >
              <ShieldCheck className="h-4 w-4" />
              {pass.trim() ? "Unlock & Encrypt" : "Close"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
