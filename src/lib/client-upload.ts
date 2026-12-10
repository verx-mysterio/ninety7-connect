import type { ItemWithSender, ScopeType } from "./types";

export async function uploadAndCreateItem(params: {
  scopeType: ScopeType;
  scopeId: string;
  file: File;
  textContent?: string;
}): Promise<ItemWithSender> {
  const prepRes = await fetch("/api/files/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      fileName: params.file.name || "shared-file",
      fileSize: params.file.size,
      mimeType: params.file.type || "application/octet-stream",
    }),
  });

  if (!prepRes.ok) {
    const err = await prepRes.json().catch(() => ({}));
    throw new Error(err.error || "Failed to prepare upload");
  }

  const target = (await prepRes.json()) as {
    mode: "direct_local" | "signed_supabase";
    storageKey: string;
    uploadUrl: string;
  };

  if (target.mode === "direct_local") {
    const fd = new FormData();
    fd.append("storageKey", target.storageKey);
    fd.append("scopeType", params.scopeType);
    fd.append("scopeId", params.scopeId);
    fd.append("file", params.file);

    const upRes = await fetch(target.uploadUrl, {
      method: "POST",
      body: fd,
    });
    if (!upRes.ok) {
      const err = await upRes.json().catch(() => ({}));
      throw new Error(err.error || "Failed to upload file");
    }
  } else {
    const fd = new FormData();
    fd.append("cacheControl", "3600");
    fd.append("", params.file);

    const upRes = await fetch(target.uploadUrl, {
      method: "PUT",
      body: fd,
    });
    if (!upRes.ok) {
      throw new Error("Failed to upload file to cloud storage");
    }
  }

  const itemRes = await fetch("/api/items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      textContent: params.textContent || undefined,
      fileName: params.file.name || "shared-file",
      fileSize: params.file.size,
      mimeType: params.file.type || "application/octet-stream",
      storageKey: target.storageKey,
    }),
  });

  if (!itemRes.ok) {
    const err = await itemRes.json().catch(() => ({}));
    throw new Error(err.error || "Failed to save shared file");
  }

  const data = (await itemRes.json()) as { item: ItemWithSender };
  return data.item;
}
