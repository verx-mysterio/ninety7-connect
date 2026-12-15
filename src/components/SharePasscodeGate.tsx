"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";

export function SharePasscodeGate({
  token,
  schoolName,
  senderName,
}: {
  token: string;
  schoolName: string;
  senderName: string;
}) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!passcode.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(token)}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid passcode");
        return;
      }
      window.location.reload();
    } catch {
      setError("Network error while verifying passcode.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#efeae2] p-4 dark:bg-[#0b141a]">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-xl dark:border-slate-800 dark:bg-[#202c33]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#00a884]/15 text-[#00a884]">
          <KeyRound className="h-6 w-6" />
        </div>
        <h1 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
          Protected School Transfer
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-[#8696a0]">
          {schoolName} · Shared by {senderName}. Enter the 4-digit passcode to view or download.
        </p>

        <form onSubmit={handleUnlock} className="mt-5 space-y-3">
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={12}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Enter passcode"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center text-base font-bold tracking-[0.25em] outline-none focus:border-[#00a884] dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
          />
          {error && <p className="text-xs font-medium text-rose-500">{error}</p>}
          <button
            type="submit"
            disabled={loading || !passcode.trim()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#008f6f] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? "Verifying..." : "Unlock Transfer"}
          </button>
        </form>
      </div>
    </main>
  );
}
