import type { GameState } from "./state";
import type { QualityTier } from "./config";

export interface HudSnapshot {
  state: GameState;
  score: number;
  bestScore: number;
  bestTime: number;
  totalFishBank: number;
  fish: number;
  hearts: number;
  maxHearts: number;
  speedKmh: number;
  distance: number;
  stageLength: number;
  progress: number;
  surge: number;
  surging: boolean;
  bellCooldown: number;
  bellCooldownMax: number;
  combo: number;
  comboTimer: number;
  muted: boolean;
  quality: QualityTier;
  time: number;
  toast: string;
  toastTone: "info" | "good" | "warn" | "gold";
  toastRemaining: number;
  damageFlash: number;
  isNewBest: boolean;
  smashed: number;
  tutorial: string;
  tutorialStep: number;
  cause: string;
  fps: number;
  drawCalls: number;
  triangles: number;
}

export type GameCommand =
  | "start"
  | "pause"
  | "resume"
  | "restart"
  | "menu"
  | "mute"
  | "quality"
  | "jump"
  | "surge"
  | "bell";

export interface UiBridge {
  getSnapshot(): HudSnapshot;
  subscribe(fn: () => void): () => void;
  command(cmd: GameCommand): void;
  setTouch(axis: "left" | "right" | "pedal" | "brake" | "surge", down: boolean): void;
}
