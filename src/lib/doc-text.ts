import JSZip from "jszip";

function normalizeWhitespace(text: string): string {
  return text.replace(/[^\x20-\x7E\n\r\t\u0900-\u097F]+/g, " ").replace(/\s+/g, " ").trim();
}

function extractPdfAsciiStrings(bytes: Uint8Array): string {
  // Fast zero-dependency extraction of literal PDF text tokens `(text)`
  const limit = Math.min(bytes.byteLength, 2 * 1024 * 1024);
  const raw = new TextDecoder("latin1").decode(bytes.subarray(0, limit));
  const chunks: string[] = [];
  const regex = /\(([^()\\]{2,120})\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const clean = match[1].replace(/[^a-zA-Z0-9 .,:;/@#&()_-]+/g, " ").trim();
    if (clean.length >= 2 && /[a-zA-Z0-9]/.test(clean)) {
      chunks.push(clean);
    }
    if (chunks.join(" ").length > 6000) break;
  }
  return normalizeWhitespace(chunks.join(" ")).slice(0, 6000);
}

export async function extractSearchableFileText(file: File): Promise<string | null> {
  try {
    const name = file.name.toLowerCase();
    const mime = (file.type || "").toLowerCase();

    if (
      name.endsWith(".txt") ||
      name.endsWith(".csv") ||
      name.endsWith(".tsv") ||
      name.endsWith(".json") ||
      name.endsWith(".md") ||
      name.endsWith(".log") ||
      mime.startsWith("text/")
    ) {
      const text = await file.slice(0, 200_000).text();
      const cleaned = normalizeWhitespace(text).slice(0, 6000);
      return cleaned || null;
    }

    if (name.endsWith(".xlsx") || mime.includes("spreadsheetml")) {
      const buf = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buf);
      const shared = zip.file("xl/sharedStrings.xml");
      if (shared) {
        const xml = await shared.async("string");
        const text = xml.replace(/<[^>]+>/g, " ");
        const cleaned = normalizeWhitespace(text).slice(0, 6000);
        return cleaned || null;
      }
    }

    if (name.endsWith(".pdf") || mime.includes("pdf")) {
      const buf = await file.arrayBuffer();
      const cleaned = extractPdfAsciiStrings(new Uint8Array(buf));
      return cleaned || null;
    }

    return null;
  } catch {
    return null;
  }
}
