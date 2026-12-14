"use client";

export async function compressImageIfNeeded(
  file: File,
  enabled: boolean
): Promise<File> {
  if (
    !enabled ||
    !file.type.startsWith("image/") ||
    file.type.includes("gif") ||
    file.type.includes("svg") ||
    file.size <= 160 * 1024
  ) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const targetMime = file.type === "image/png" ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), targetMime, 0.82)
    );

    if (!blob || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "");
    const ext = targetMime === "image/webp" ? "webp" : "jpg";
    return new File([blob], `${baseName}.${ext}`, { type: targetMime });
  } catch {
    return file;
  }
}
