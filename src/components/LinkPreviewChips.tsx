"use client";

import { ExternalLink, Globe } from "lucide-react";
import { useEffect, useState } from "react";

interface LinkMeta {
  url: string;
  hostname: string;
  title: string;
  description: string;
}

const metaCache = new Map<string, LinkMeta>();

export function LinkPreviewChips({ urls }: { urls: string[] }) {
  const [cards, setCards] = useState<LinkMeta[]>([]);

  useEffect(() => {
    const unique = Array.from(new Set(urls)).slice(0, 2);
    if (unique.length === 0) {
      setCards([]);
      return;
    }

    let cancelled = false;
    Promise.all(
      unique.map(async (u) => {
        const cached = metaCache.get(u);
        if (cached) return cached;
        try {
          const res = await fetch(`/api/link-preview?url=${encodeURIComponent(u)}`);
          if (res.ok) {
            const data = (await res.json()) as LinkMeta;
            metaCache.set(u, data);
            return data;
          }
        } catch {
          // Fallback cleanly
        }
        try {
          const host = new URL(u).hostname.replace(/^www\./, "");
          return { url: u, hostname: host, title: host, description: "" };
        } catch {
          return { url: u, hostname: "Link", title: u, description: "" };
        }
      })
    ).then((resolved) => {
      if (!cancelled) setCards(resolved);
    });

    return () => {
      cancelled = true;
    };
  }, [urls]);

  if (cards.length === 0) return null;

  return (
    <div className="mt-2 space-y-1.5">
      {cards.map((c) => (
        <a
          key={c.url}
          href={c.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-start gap-2.5 rounded-xl border border-black/10 bg-white/75 p-2.5 text-left transition hover:bg-white dark:border-white/10 dark:bg-black/25 dark:hover:bg-black/40"
        >
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#00a884]/15 text-[#008069] dark:text-[#00a884]">
            <Globe className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-[11px] font-bold text-slate-900 dark:text-white">
              <span className="truncate">{c.title}</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
            </div>
            {c.description && (
              <p className="mt-0.5 line-clamp-1 text-[10.5px] text-slate-600 dark:text-slate-300">
                {c.description}
              </p>
            )}
            <div className="mt-0.5 truncate text-[10px] font-medium text-[#027eb5] dark:text-[#53bdeb]">
              {c.hostname}
            </div>
          </div>
        </a>
      ))}
    </div>
  );
}
