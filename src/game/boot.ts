import { PelicanGame } from "./game";
import { gameBridge } from "./bridge";

let active: { game: PelicanGame; detachBridge: () => void } | null = null;

export function startGame(canvas: HTMLCanvasElement): void {
  stopGame();
  const game = new PelicanGame(canvas);
  const detachBridge = gameBridge.attach(game);
  active = { game, detachBridge };
}

export function stopGame(): void {
  if (!active) return;
  active.detachBridge();
  active.game.dispose();
  active = null;
}
