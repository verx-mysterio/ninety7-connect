import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

function isPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "127.0.0.1" ||
    lower === "0.0.0.0" ||
    lower === "::1"
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}

function extractMeta(html: string, key: string): string {
  const og = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
    "i"
  ).exec(html);
  if (og) return og[1];
  const rev = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
    "i"
  ).exec(html);
  return rev ? rev[1] : "";
}

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const rawUrl = (searchParams.get("url") || "").trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: "Invalid URL." }, { status: 400 });
  }
  if (!["http:", "https:"].includes(parsed.protocol) || isPrivateHost(parsed.hostname)) {
    return NextResponse.json({ error: "Blocked host." }, { status: 400 });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: { "User-Agent": "Ninety7ConnectBot/1.0" },
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      return NextResponse.json({
        url: parsed.toString(),
        hostname: parsed.hostname,
        title: parsed.hostname,
        description: "",
      });
    }

    const html = (await res.text()).slice(0, 48_000);
    const titleTag = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1] || "";
    const ogTitle = extractMeta(html, "og:title");
    const desc =
      extractMeta(html, "og:description") || extractMeta(html, "description");

    return NextResponse.json({
      url: parsed.toString(),
      hostname: parsed.hostname.replace(/^www\./, ""),
      title: (ogTitle || titleTag || parsed.hostname).replace(/\s+/g, " ").trim().slice(0, 120),
      description: desc.replace(/\s+/g, " ").trim().slice(0, 180),
    });
  } catch {
    return NextResponse.json({
      url: parsed.toString(),
      hostname: parsed.hostname.replace(/^www\./, ""),
      title: parsed.hostname.replace(/^www\./, ""),
      description: "",
    });
  }
}
