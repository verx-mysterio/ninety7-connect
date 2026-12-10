import type { ItemType } from "./types";

export function canonicalDmScopeId(userA: string, userB: string): string {
  return [userA, userB].sort().join("__");
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "room";
}

export function classifyItemType(
  mimeType?: string | null,
  fileName?: string | null,
  hasText?: boolean
): ItemType {
  const mime = (mimeType || "").toLowerCase();
  const ext = (fileName || "").split(".").pop()?.toLowerCase() || "";

  if (!fileName && !mime && hasText) {
    return "text";
  }
  if (
    mime.startsWith("audio/") ||
    ["mp3", "ogg", "wav", "m4a", "aac", "opus"].includes(ext)
  ) {
    return "audio";
  }
  if (
    mime.startsWith("image/") ||
    ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "heic"].includes(ext)
  ) {
    return "image";
  }
  if (
    mime.startsWith("video/") ||
    ["mp4", "webm", "mov", "m4v", "mkv", "avi"].includes(ext)
  ) {
    return "video";
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (!fileName && hasText) {
    return "text";
  }
  return "file";
}

export function detectPlatform(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes("android")) return "Android";
  if (ua.includes("iphone") || ua.includes("ipad") || ua.includes("ipod")) return "iOS";
  if (ua.includes("windows")) return "Windows PC";
  if (ua.includes("macintosh") || ua.includes("mac os")) return "Mac";
  if (ua.includes("linux")) return "Linux";
  if (ua.includes("ninety7-tray") || ua.includes("python")) return "Windows Tray";
  return "Web Browser";
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let idx = 0;
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024;
    idx++;
  }
  return `${size.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"']+/gi);
  return matches ? Array.from(new Set(matches)) : [];
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned || "shared-file";
}
