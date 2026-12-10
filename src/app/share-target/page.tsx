"use client";

import { ArrowLeft, FileIcon, Send, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { uploadAndCreateItem } from "@/lib/client-upload";
import type { BootstrapPayload, ScopeType } from "@/lib/types";
import { canonicalDmScopeId, formatBytes } from "@/lib/utils";

interface PendingSharePayload {
  title: string;
  text: string;
  url: string;
  files: Array<{
    name: string;
    type: string;
    size: number;
    buffer: ArrayBuffer;
  }>;
}

function readPendingShare(): Promise<PendingSharePayload | null> {
  return new Promise((resolve) => {
    const req = indexedDB.open("ninety7-share-inbox", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("pending")) {
        req.result.createObjectStore("pending");
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("pending", "readonly");
      const getReq = tx.objectStore("pending").get("latest");
      getReq.onsuccess = () => resolve((getReq.result as PendingSharePayload) || null);
      getReq.onerror = () => resolve(null);
    };
    req.onerror = () => resolve(null);
  });
}

function clearPendingShare(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.open("ninety7-share-inbox", 1);
    req.onsuccess = () => {
      const tx = req.result.transaction("pending", "readwrite");
      tx.objectStore("pending").delete("latest");
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    };
    req.onerror = () => resolve();
  });
}

export default function ShareTargetPage() {
  const router = useRouter();
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [payload, setPayload] = useState<PendingSharePayload | null>(null);
  const [targetValue, setTargetValue] = useState<string>("personal");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/bootstrap", { cache: "no-store" }).then((r) => r.json() as Promise<BootstrapPayload>),
      readPendingShare(),
    ])
      .then(([boot, shared]) => {
        setBootstrap(boot);
        setPayload(shared);
        if (shared) {
          const parts = [shared.title, shared.text, shared.url].filter(Boolean);
          setNote(parts.join("\n"));
        }
      })
      .catch(() => {});
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bootstrap?.user) return;

    setSending(true);
    setError(null);
    try {
      let scopeType: ScopeType = "personal";
      let scopeId = bootstrap.user.id;
      if (targetValue.startsWith("room:")) {
        scopeType = "room";
        scopeId = targetValue.slice(5);
      } else if (targetValue.startsWith("dm:")) {
        scopeType = "dm";
        scopeId = canonicalDmScopeId(bootstrap.user.id, targetValue.slice(3));
      }

      const files = (payload?.files || []).map(
        (f) => new File([f.buffer], f.name, { type: f.type || "application/octet-stream" })
      );

      if (files.length > 0) {
        for (let i = 0; i < files.length; i++) {
          await uploadAndCreateItem({
            scopeType,
            scopeId,
            file: files[i],
            textContent: i === 0 && note.trim() ? note.trim() : undefined,
          });
        }
      } else if (note.trim()) {
        const res = await fetch("/api/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scopeType,
            scopeId,
            textContent: note.trim(),
          }),
        });
        if (!res.ok) throw new Error("Failed to send shared text");
      }

      await clearPendingShare();
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  };

  if (!bootstrap) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading share receiver...
      </div>
    );
  }

  if (!bootstrap.authenticated || !bootstrap.user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg">
          <h1 className="text-lg font-bold text-slate-900">Device Not Connected</h1>
          <p className="mt-2 text-sm text-slate-600">
            Connect this device with your school invite QR/code first, then share directly from any
            app.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Go to Ninety7 Connect
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">Share to Ninety7 Connect</h1>
              <p className="text-xs text-slate-500">Pick an office room, staff member, or My Devices</p>
            </div>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            App
          </Link>
        </div>

        <form onSubmit={handleSend} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Destination</label>
            <select
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
            >
              <option value="personal">My Devices (Personal Sync)</option>
              <optgroup label="Office Rooms">
                {bootstrap.rooms.map((r) => (
                  <option key={r.id} value={`room:${r.id}`}>
                    # {r.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Staff Direct">
                {bootstrap.staff
                  .filter((s) => s.id !== bootstrap.user?.id)
                  .map((s) => (
                    <option key={s.id} value={`dm:${s.id}`}>
                      {s.name} ({s.title})
                    </option>
                  ))}
              </optgroup>
            </select>
          </div>

          {payload && payload.files.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-700">
                Attached Files ({payload.files.length})
              </div>
              {payload.files.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs"
                >
                  <FileIcon className="h-4 w-4 text-indigo-600" />
                  <span className="flex-1 truncate font-medium text-slate-800">{f.name}</span>
                  <span className="text-slate-400">{formatBytes(f.size)}</span>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Text / Link / Caption
            </label>
            <textarea
              rows={4}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note or shared text..."
              className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-indigo-500"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
          )}

          <button
            type="submit"
            disabled={sending || (!note.trim() && !(payload?.files.length))}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sending ? "Sending..." : "Send Now"}
          </button>
        </form>
      </div>
    </div>
  );
}
