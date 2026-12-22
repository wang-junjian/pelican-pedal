import type { GameCommand, HudSnapshot, UiBridge } from "./types";
import { GAME_CONFIG } from "./config";

const fallback: HudSnapshot = {
  state: "title", score: 0, bestScore: 0, bestTime: 0, totalFishBank: 0,
  fish: 0, hearts: GAME_CONFIG.maxHearts, maxHearts: GAME_CONFIG.maxHearts,
  speedKmh: 0, distance: 0, stageLength: GAME_CONFIG.stageLength, progress: 0,
  surge: 45, surging: false, bellCooldown: 0, bellCooldownMax: GAME_CONFIG.bellCooldown,
  combo: 1, comboTimer: 0, muted: false, quality: "high", time: 0,
  toast: "", toastTone: "info", toastRemaining: 0, damageFlash: 0, isNewBest: false, smashed: 0,
  tutorial: "", tutorialStep: 0, cause: "", fps: 60, drawCalls: 0, triangles: 0,
};

class Bridge implements UiBridge {
  private impl: UiBridge | null = null;
  private detach: (() => void) | null = null;
  private listeners = new Set<() => void>();

  attach(impl: UiBridge): () => void {
    this.detach?.();
    this.impl = impl;
    this.detach = impl.subscribe(() => this.emit());
    this.emit();
    return () => {
      if (this.impl === impl) {
        this.detach?.();
        this.detach = null;
        this.impl = null;
      }
    };
  }

  private emit(): void { for (const fn of this.listeners) fn(); }
  getSnapshot = (): HudSnapshot => this.impl ? this.impl.getSnapshot() : fallback;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  command = (cmd: GameCommand): void => { this.impl?.command(cmd); };
  setTouch = (axis: "left" | "right" | "pedal" | "brake" | "surge", down: boolean): void => {
    this.impl?.setTouch(axis, down);
  };
}

export const gameBridge = new Bridge();
