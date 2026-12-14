"use client";

export const SOUND_PREF_KEY = "n97_sound_enabled";
export const WALLPAPER_PREF_KEY = "n97_wallpaper";

export type ChatWallpaperId = "default" | "mint" | "sky" | "cream" | "midnight";

export const CHAT_WALLPAPERS: Array<{ id: ChatWallpaperId; label: string; swatch: string }> = [
  { id: "default", label: "Classic Pattern", swatch: "bg-[#efeae2]" },
  { id: "mint", label: "Soft Mint", swatch: "bg-[#e3f4ec]" },
  { id: "sky", label: "Calm Sky", swatch: "bg-[#e7f1fb]" },
  { id: "cream", label: "Warm Paper", swatch: "bg-[#faf3e0]" },
  { id: "midnight", label: "Deep Dark", swatch: "bg-[#0b141a]" },
];

export function playNotificationChime(): void {
  if (typeof window === "undefined") return;
  try {
    const saved = localStorage.getItem(SOUND_PREF_KEY);
    if (saved === "0") return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(587.33, 0, 0.14);
    playTone(880.0, 0.11, 0.18);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Audio playback may be blocked until first interaction
  }
}
