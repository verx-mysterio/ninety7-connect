"use client";

import { extractSearchableFileText } from "@/lib/doc-text";
import type { ItemWithSender, ScopeType } from "@/lib/types";

async function computeSha256Hex(file: File): Promise<string | null> {
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    // Skip hashing huge multi-hundred-MB files if ever raised; fast < 45MB in native WebCrypto
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

function uploadWithXhr(params: {
  method: "POST" | "PUT";
  url: string;
  body: XMLHttpRequestBodyInit;
  headers?: Record<string, string>;
  onProgress?: (percent: number) => void;
}): Promise<{ ok: boolean; status: number; json: () => Promise<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(params.method, params.url, true);
    if (params.headers) {
      for (const [k, v] of Object.entries(params.headers)) {
        xhr.setRequestHeader(k, v);
      }
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(96, Math.max(5, Math.round((ev.loaded / ev.total) * 96)));
        params.onProgress?.(pct);
      }
    };
    xhr.onload = () => {
      const ok = xhr.status >= 200 && xhr.status < 300;
      resolve({
        ok,
        status: xhr.status,
        json: async () => {
          try {
            return JSON.parse(xhr.responseText || "{}") as Record<string, unknown>;
          } catch {
            return {};
          }
        },
      });
    };
    xhr.onerror = () => reject(new Error("Network error while uploading file."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.send(params.body);
  });
}

export async function uploadAndCreateItem(params: {
  scopeType: ScopeType;
  scopeId: string;
  file: File;
  textContent?: string;
  onProgress?: (percent: number) => void;
  replyToItemId?: string | null;
  allowAck?: boolean;
  scheduledFor?: string | null;
  taskAssigneeId?: string | null;
  taskDueAt?: string | null;
  viewOnce?: boolean;
  isEncrypted?: boolean;
}): Promise<ItemWithSender> {
  params.onProgress?.(2);
  const [fileHash, extractedText] = await Promise.all([
    computeSha256Hex(params.file),
    params.isEncrypted ? Promise.resolve(null) : extractSearchableFileText(params.file),
  ]);
  params.onProgress?.(6);

  const prepareRes = await fetch("/api/files/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      fileName: params.file.name,
      fileSize: params.file.size,
      mimeType: params.file.type || "application/octet-stream",
      fileHash,
    }),
  });
  const target = await prepareRes.json();
  if (!prepareRes.ok) {
    throw new Error(target.error || "Could not prepare upload.");
  }

  if (target.mode === "deduplicated") {
    params.onProgress?.(95);
  } else if (target.mode === "signed_supabase") {
    const uploadRes = await uploadWithXhr({
      method: "PUT",
      url: target.uploadUrl,
      body: params.file,
      headers: {
        "Content-Type": params.file.type || "application/octet-stream",
      },
      onProgress: params.onProgress,
    });
    if (!uploadRes.ok) {
      throw new Error("Upload to school storage bucket failed.");
    }
  } else {
    const form = new FormData();
    form.append("scopeType", params.scopeType);
    form.append("scopeId", params.scopeId);
    form.append("storageKey", target.storageKey);
    form.append("file", params.file);
    const uploadRes = await uploadWithXhr({
      method: "POST",
      url: target.uploadUrl,
      body: form,
      onProgress: params.onProgress,
    });
    if (!uploadRes.ok) {
      const errData = (await uploadRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(String(errData.error || "Local file upload failed."));
    }
  }

  params.onProgress?.(98);
  const createRes = await fetch("/api/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      textContent: params.textContent,
      fileName: params.file.name,
      fileSize: params.file.size,
      mimeType: params.file.type || "application/octet-stream",
      storageKey: target.storageKey,
      fileHash,
      replyToItemId: params.replyToItemId || undefined,
      allowAck: params.allowAck,
      scheduledFor: params.scheduledFor || undefined,
      taskAssigneeId: params.taskAssigneeId || undefined,
      taskDueAt: params.taskDueAt || undefined,
      extractedText: extractedText || undefined,
      viewOnce: Boolean(params.viewOnce),
      isEncrypted: Boolean(params.isEncrypted),
    }),
  });
  const created = await createRes.json();
  if (!createRes.ok) {
    throw new Error(created.error || "Failed to save uploaded item.");
  }
  params.onProgress?.(100);
  return created.item as ItemWithSender;
}
