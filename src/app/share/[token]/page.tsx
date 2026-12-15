import { cookies } from "next/headers";
import { Download, FileText, ShieldCheck } from "lucide-react";
import { SharePasscodeGate } from "@/components/SharePasscodeGate";
import { expectedSharePassCookieValue, sharePassCookieName } from "@/lib/share-cookie";
import { getStore } from "@/lib/store";
import { formatBytes } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PublicSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const store = getStore();
  const data = await store.getShareLinkByToken(token);

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f0f2f5] p-4 dark:bg-[#0b141a]">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl dark:border-slate-800 dark:bg-[#202c33]">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Share Link Expired or Invalid
          </h1>
          <p className="mt-2 text-xs text-slate-500 dark:text-[#8696a0]">
            This temporary link has expired or been removed by the school sender. Request a fresh link if needed.
          </p>
        </div>
      </main>
    );
  }

  if (data.passcodeHash) {
    const cookieStore = await cookies();
    const cookieVal = cookieStore.get(sharePassCookieName(token))?.value;
    if (cookieVal !== expectedSharePassCookieValue(token, data.passcodeHash)) {
      return (
        <SharePasscodeGate
          token={token}
          schoolName={data.schoolName}
          senderName={data.item.senderName}
        />
      );
    }
  }

  const { item, link, schoolName } = data;
  const fileUrl = `/api/share/${encodeURIComponent(token)}/file`;
  const downloadUrl = `/api/share/${encodeURIComponent(token)}/file?download=1`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#efeae2] p-4 dark:bg-[#0b141a]">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-700/70">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#00a884] text-sm font-extrabold text-white">
              97
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 dark:text-white">
                {schoolName}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-[#8696a0]">
                Shared by {item.senderName} · Temporary Read-Only Link
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3 w-3" />
            Verified
          </span>
        </div>

        <div className="mt-5 space-y-4">
          {item.itemType === "image" && item.storageKey && (
            <img
              src={fileUrl}
              alt={item.fileName || "Shared photo"}
              className="max-h-96 w-full rounded-2xl border border-slate-200 object-contain dark:border-slate-700"
            />
          )}

          {item.itemType === "video" && item.storageKey && (
            <video
              src={fileUrl}
              controls
              playsInline
              className="max-h-96 w-full rounded-2xl bg-black"
            />
          )}

          {item.itemType === "audio" && item.storageKey && (
            <audio src={fileUrl} controls className="w-full" />
          )}

          {item.textContent && (
            <div className="whitespace-pre-wrap rounded-2xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 dark:bg-[#111b21] dark:text-slate-100">
              {item.textContent}
            </div>
          )}

          {item.storageKey && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-[#111b21]">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-5 w-5 shrink-0 text-[#00a884]" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                    {item.fileName || "Shared File"}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatBytes(item.fileSize)}
                  </div>
                </div>
              </div>
              <a
                href={downloadUrl}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00a884] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008f6f]"
              >
                <Download className="h-4 w-4" />
                Download
              </a>
            </div>
          )}
        </div>

        <div className="mt-5 text-center text-[11px] text-slate-400">
          Link expires {new Date(link.expiresAt).toLocaleString()}
        </div>
      </div>
    </main>
  );
}
