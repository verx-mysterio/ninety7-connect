"use client";

import {
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  Monitor,
  Share2,
  Smartphone,
  X,
} from "lucide-react";

interface AppsDownloadModalProps {
  open: boolean;
  canInstallPwa: boolean;
  onInstallPwa: () => Promise<void> | void;
  onClose: () => void;
}

export function AppsDownloadModal({
  open,
  canInstallPwa,
  onInstallPwa,
  onClose,
}: AppsDownloadModalProps) {
  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const windowsSetupHref = `/api/apps/windows-launcher${
    origin ? `?origin=${encodeURIComponent(origin)}` : ""
  }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#202c33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 bg-[#f0f2f5] px-6 py-4 dark:border-slate-700/70 dark:bg-[#111b21]">
          <div className="flex items-center gap-3">
            <img
              src="/icon-192.png?v=5"
              alt="Ninety7 Connect"
              className="h-10 w-10 rounded-2xl shadow-sm"
            />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Windows & Mobile Apps
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8696a0]">
                Run Ninety7 Connect as a native-style app on every school PC, laptop & phone
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
          {/* Proper Windows Desktop Application (.EXE) */}
          <div className="order-2 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-[#111b21] md:order-1">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
                  <Monitor className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Windows Native Desktop App (.EXE)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-[#aebac1]">
                    Standalone Electron Windows application with system tray icon, Ctrl+Alt+9 hotkey,
                    automatic PC clipboard sync, and dedicated 97 app window (or instant .cmd launcher).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href="https://github.com/verx-mysterio/ninety7-connect/releases/download/latest-apps/Ninety7-Connect-Setup.exe"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Download className="h-4 w-4" />
                  Download Setup (.EXE)
                </a>
                <a
                  href="https://github.com/verx-mysterio/ninety7-connect/releases/download/latest-apps/Ninety7-Connect-Portable.exe"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-[#202c33] dark:text-indigo-300"
                >
                  Portable .EXE
                </a>
                <a
                  href={windowsSetupHref}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
                >
                  <Laptop className="h-4 w-4" />
                  Quick App (.cmd)
                </a>
                {canInstallPwa && (
                  <button
                    type="button"
                    onClick={onInstallPwa}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-3 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
                  >
                    1-Click Install
                  </button>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-[#8696a0]">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00a884]" />
                Native System Tray &amp; Live Clipboard Sync
              </span>
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00a884]" />
                97 Brand Logo on Desktop &amp; Taskbar
              </span>
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00a884]" />
                Stays permanently paired
              </span>
            </div>
          </div>

          {/* Proper Android App (.APK) */}
          <div className="order-1 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-[#111b21] md:order-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#00a884] text-white">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Native Android App (.APK)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-[#aebac1]">
                    Proper standalone Android app with the official 97 adaptive launcher icon,
                    native splash screen, push alerts &amp; permanent session.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href="https://github.com/verx-mysterio/ninety7-connect/releases/download/latest-apps/Ninety7-Connect.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
                >
                  <Download className="h-4 w-4" />
                  Download Android (.APK)
                </a>
                {canInstallPwa && (
                  <button
                    type="button"
                    onClick={onInstallPwa}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-[#202c33] dark:text-emerald-300"
                  >
                    Instant Web Install
                  </button>
                )}
              </div>
            </div>
            <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-[#aebac1]">
              <li>
                <strong>1.</strong> Open this site in <strong>Chrome</strong> on your phone → tap{" "}
                <strong>⋮ Menu</strong> → tap <strong>&ldquo;Install app&rdquo;</strong> (or{" "}
                <em>Add to Home screen</em>).
              </li>
              <li className="flex items-center gap-1.5">
                <Share2 className="h-3.5 w-3.5 shrink-0 text-[#00a884]" />
                <span>
                  Once installed, tap <strong>Share</strong> on any Gallery photo, PDF, or WhatsApp text
                  and pick <strong>Ninety7</strong>!
                </span>
              </li>
            </ul>
          </div>

          {/* iPhone / iPad */}
          <div className="order-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700/70 dark:bg-[#111b21]">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              iPhone & iPad (iOS)
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-[#aebac1]">
              Open in <strong>Safari</strong> → tap the <strong>Share (↑)</strong> icon at the bottom →
              tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>. Launches full-screen and stays logged in.
            </p>
          </div>

          <div className="order-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700/70 dark:bg-[#111b21]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Standalone Installer Packages (.EXE & .APK)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-[#aebac1]">
                  Compiled automatically with the official Ninety7 Connect 97 brand icon via GitHub Actions.
                </p>
              </div>
              <a
                href="https://github.com/verx-mysterio/ninety7-connect/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-100"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                GitHub Releases
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
