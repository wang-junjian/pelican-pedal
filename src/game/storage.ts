const PREFIX = "pelican-pedal.";
import type { QualityTier } from "./config";

function safeGet(key: string): string | null {
  try { return localStorage.getItem(PREFIX + key); } catch { return null; }
}
function safeSet(key: string, value: string): void {
  try { localStorage.setItem(PREFIX + key, value); } catch { /* private mode */ }
}

export interface SaveData {
  bestScore: number;
  bestTime: number;
  totalFish: number;
  muted: boolean;
  quality: QualityTier;
}

const DEFAULTS: SaveData = { bestScore: 0, bestTime: 0, totalFish: 0, muted: false, quality: "high" };

export function loadSave(): SaveData {
  try {
    const raw = safeGet("save-v1");
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      bestScore: Number.isFinite(parsed.bestScore) ? Math.max(0, Math.floor(parsed.bestScore!)) : 0,
      bestTime: Number.isFinite(parsed.bestTime) ? Math.max(0, parsed.bestTime!) : 0,
      totalFish: Number.isFinite(parsed.totalFish) ? Math.max(0, Math.floor(parsed.totalFish!)) : 0,
      muted: parsed.muted === true,
      quality: parsed.quality === "low" ? "low" : "high",
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function storeSave(data: SaveData): void {
  safeSet("save-v1", JSON.stringify(data));
}
