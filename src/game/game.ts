import * as THREE from "three";
import { GameLoop } from "./engine";
import { GameStateMachine, type GameState } from "./state";
import { AudioSystem } from "./audio";
import { PelicanBike } from "./pelicanModel";
import { CoastalWorld } from "./world";
import { EntityWorld, type ObstacleKind, type ObstacleSlot, type ThiefGull } from "./entities";
import { Effects } from "./effects";
import { GAME_CONFIG, type QualityTier } from "./config";
import { loadSave, storeSave, type SaveData } from "./storage";
import type { GameCommand, HudSnapshot, UiBridge } from "./types";
import { mulberry32 } from "./prng";

export interface DebugApi {
  state(): HudSnapshot;
  win(): void;
  gameOver(): void;
  busy(): void;
  spawnObstacle(kind: ObstacleKind, aheadDistance?: number): void;
  spawnGull(aheadDistance?: number): void;
  teleport(distance: number): void;
  pedals(): { angle: number; maxOffset: number };
  metrics(): { renderer: string; calls: number; triangles: number; fps: number; fishActive: number; obstaclesActive: number };
}

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number };
    __GAME_READY__?: boolean;
    __pelicanDebug?: DebugApi;
  }
}

const CONTROL_CODES = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Space", "ShiftLeft", "ShiftRight", "KeyE", "Escape", "KeyP", "KeyM", "KeyR", "Enter",
]);

export class PelicanGame implements UiBridge {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private loop: GameLoop;
  private fsm = new GameStateMachine();
  private audio: AudioSystem;
  private world: CoastalWorld;
  private hero: PelicanBike;
  private entities: EntityWorld;
  private effects: Effects;
  private save: SaveData;
  private quality: QualityTier;
  private unsubFsm: () => void;

  private keys = new Set<string>();
  private pressed = new Set<string>();
  private touch = { left: false, right: false, pedal: false, brake: false, surge: false };
  private listeners = new Set<() => void>();
  private snapshot: HudSnapshot;
  private disposed = false;
  private uiTime = 0;
  private ambientTime = 0;
  private uiTimer = 0;
  private noAutoQuality = new URLSearchParams(location.search).get("noauto") === "1";
  private lowFpsSeconds = 0;

  private playerX = 0;
  private playerZ = 0;
  private playerY = 0;
  private vy = 0;
  private speed = 0;
  private steerSmoothed = 0;
  private grounded = true;
  private jumpBuffer = 0;
  private hearts: number = GAME_CONFIG.maxHearts;
  private fish = 0;
  private score = 0;
  private surge = 48;
  private surging = false;
  private surgeTapTime = 0;
  private bellCooldown = 0;
  private combo = 1;
  private fishChain = 0;
  private comboTimer = 0;
  private invulnerable = 0;
  private wobble = 0;
  private puddleSlow = 0;
  private runTime = 0;
  private cause = "";
  private isNewBest = false;
  private smashed = 0;
  private shake = 0;
  private damageFlashTime = 0;
  private pickupSfxCooldown = 0;
  private toast = "";
  private toastTone: HudSnapshot["toastTone"] = "info";
  private toastEnd = 0;
  private toastDefault = false;
  private victoryConfettiTimer = 0;
  private tutorialOverride = "";
  private tutorialOverrideUntil = 0;

  private camPos = new THREE.Vector3(7.6, 2.6, -3.5);
  private camLook = new THREE.Vector3(1.05, 1.88, 0.35);
  private camTargetPos = new THREE.Vector3();
  private camTargetLook = new THREE.Vector3();
  private lastRenderCalls = 0;
  private lastRenderTriangles = 0;
  private fps = 60;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private rendererName = "WebGL";

  constructor(private canvas: HTMLCanvasElement) {
    this.save = loadSave();
    this.quality = this.save.quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality === "high" ? 2 : 1.2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(0xcdeef0);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 900);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.audio = new AudioSystem(this.save.muted);
    this.world = new CoastalWorld(this.scene, this.quality === "high");
    this.hero = new PelicanBike(this.scene);
    this.entities = new EntityWorld(this.scene, (g) => this.onGullReach(g));
    this.effects = new Effects(this.scene);
    this.entities.reset(0);
    this.entities.setPreviewMode(true);
    this.applyQuality(false);

    this.snapshot = this.buildSnapshot();
    this.unsubFsm = this.fsm.onChange((s) => {
      if (s === "playing") this.audio.setMusicPlaying(true);
      else this.audio.setMusicPlaying(false);
      if (s === "title" || s === "paused" || s === "victory" || s === "gameover") this.persistRunSettings();
      this.emitSnapshot();
    });

    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("resize", this.onResize);
    document.addEventListener("contextmenu", this.onContextMenu);

    const gl = this.renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (ext) this.rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));

    this.loop = new GameLoop({ update: this.update, render: this.render });
    this.loop.start();
    this.installDebug();
  }

  private onContextMenu = (e: Event) => { if ((e.target as HTMLElement)?.tagName === "CANVAS") e.preventDefault(); };

  private onKeyDown = (e: KeyboardEvent) => {
    if (CONTROL_CODES.has(e.code)) e.preventDefault();
    this.keys.add(e.code);
    if (!e.repeat) this.pressed.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };

  private onBlur = () => {
    this.keys.clear();
    this.resetTouch();
    if (this.fsm.is("playing")) this.fsm.transition("paused");
  };

  private onVisibility = () => {
    if (document.hidden) {
      this.keys.clear();
      this.resetTouch();
      if (this.fsm.is("playing")) this.fsm.transition("paused");
    }
  };

  private onResize = () => {
    if (this.disposed) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  };

  private resetTouch(): void {
    for (const k of Object.keys(this.touch) as Array<keyof typeof this.touch>) this.touch[k] = false;
  }

  get state(): GameState { return this.fsm.state; }

  getSnapshot = (): HudSnapshot => this.snapshot;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  command = (cmd: GameCommand): void => {
    if (this.disposed) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    switch (cmd) {
      case "start":
      case "restart":
        this.startRun();
        break;
      case "pause":
        if (this.fsm.is("playing")) { this.audio.sfx("ui"); this.fsm.transition("paused"); }
        break;
      case "resume":
        if (this.fsm.is("paused")) { this.audio.sfx("ui"); this.fsm.transition("playing"); }
        break;
      case "menu":
        this.returnToTitle();
        break;
      case "mute": {
        this.save.muted = this.audio.toggleMute();
        storeSave(this.save);
        this.emitSnapshot();
        break;
      }
      case "quality":
        this.quality = this.quality === "high" ? "low" : "high";
        this.applyQuality(true);
        break;
      case "jump":
        this.jumpBuffer = 0.16;
        break;
      case "surge":
        this.requestSurgeBurst();
        break;
      case "bell":
        this.ringBell();
        break;
    }
    this.emitSnapshot();
  };

  setTouch = (axis: "left" | "right" | "pedal" | "brake" | "surge", down: boolean): void => {
    if (axis === "surge" && down && !this.touch.surge) this.requestSurgeBurst();
    this.touch[axis] = down;
  };

  private applyQuality(notify: boolean): void {
    const high = this.quality === "high";
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 2 : 1.15));
    this.renderer.shadowMap.enabled = high;
    this.world.setQuality(high);
    this.save.quality = this.quality;
    storeSave(this.save);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (notify) {
      this.audio.sfx("ui");
      this.showToast(high ? "高画质：柔和阴影与高清海面已开启" : "省电画质：降低像素比与阴影开销", "info", 2.2);
    }
    this.emitSnapshot();
  }

  private persistRunSettings(): void {
    this.save.muted = this.audio.muted;
    this.save.quality = this.quality;
    storeSave(this.save);
  }

  private startRun(): void {
    this.playerX = 0; this.playerZ = 0; this.playerY = 0;
    this.vy = 0; this.speed = GAME_CONFIG.cruiseSpeed * 0.85;
    this.steerSmoothed = 0; this.grounded = true; this.jumpBuffer = 0;
    this.hearts = GAME_CONFIG.maxHearts; this.fish = 0; this.score = 0;
    this.surge = 48; this.surging = false; this.surgeTapTime = 0;
    this.bellCooldown = 0; this.combo = 1; this.fishChain = 0; this.comboTimer = 0;
    this.invulnerable = 0; this.wobble = 0; this.puddleSlow = 0;
    this.runTime = 0; this.cause = ""; this.isNewBest = false; this.smashed = 0;
    this.shake = 0; this.damageFlashTime = 0; this.tutorialOverride = ""; this.tutorialOverrideUntil = 0;
    this.keys.clear();
    this.pressed.clear();
    this.resetTouch();
    this.effects.reset();
    this.entities.setPreviewMode(false);
    this.entities.reset(0);
    this.hero.root.position.set(0, 0, 0);
    this.hero.root.rotation.set(0, 0, 0);
    this.hero.lean.rotation.set(0, 0, 0);
    if (this.fsm.is("title") || this.fsm.is("gameover") || this.fsm.is("victory")) this.fsm.transition("playing");
    else if (this.fsm.is("paused")) this.fsm.transition("playing");
    this.camPos.set(1.8, 4.4, 9.5);
    this.camLook.set(0, 1.8, -8);
    this.audio.sfx("start");
    this.showToast("出发！跟着鱼群骑向灯塔", "good", 2.8);
    this.emitSnapshot();
  }

  private returnToTitle(): void {
    if (!this.fsm.is("title")) {
      this.fsm.transition("title");
    }
    this.playerX = 0; this.playerZ = 0; this.playerY = 0; this.vy = 0;
    this.speed = 0; this.surging = false; this.surgeTapTime = 0; this.invulnerable = 0; this.wobble = 0;
    this.keys.clear(); this.pressed.clear(); this.resetTouch();
    this.effects.reset();
    this.entities.reset(0);
    this.entities.setPreviewMode(true);
    this.hero.root.position.set(0, 0, 0);
    this.hero.root.rotation.set(0, 0, 0);
    this.hero.lean.rotation.set(0, 0, 0);
    this.camPos.set(7.6, 2.6, -3.5);
    this.camLook.set(1.05, 1.88, 0.35);
    this.audio.sfx("ui");
    this.emitSnapshot();
  }

  private finishRun(won: boolean, reason = ""): void {
    if (!this.fsm.is("playing")) return;
    this.surging = false;
    this.surgeTapTime = 0;
    this.cause = reason;
    const prevBest = this.save.bestScore;
    this.isNewBest = this.score > prevBest;
    if (this.score > this.save.bestScore) this.save.bestScore = this.score;
    if (won && (this.save.bestTime === 0 || this.runTime < this.save.bestTime)) this.save.bestTime = this.runTime;
    this.save.totalFish += this.fish;
    storeSave(this.save);
    if (won) {
      this.victoryConfettiTimer = 0;
      this.effects.burst(this.playerX, 3.5, this.playerZ - 2, 70, 0xffc83d, "confetti");
      this.audio.sfx("win");
      this.fsm.transition("victory");
    } else {
      this.audio.sfx("lose");
      this.shake = 0.8;
      this.effects.burst(this.playerX, 2.2, this.playerZ, 34, 0xfff6df, "feather");
      this.fsm.transition("gameover");
    }
    this.emitSnapshot();
  }

  private showToast(text: string, tone: HudSnapshot["toastTone"] = "info", seconds = 2.4): void {
    this.toast = text;
    this.toastTone = tone;
    this.toastEnd = this.uiTime + seconds;
  }

  private requestSurgeBurst(): void {
    if (!this.fsm.is("playing")) return;
    if (this.surge < 10 && !this.surging) {
      this.showToast("鱼力不足！多吃小鱼补充鱼力", "warn", 1.8);
      return;
    }
    this.surgeTapTime = Math.max(this.surgeTapTime, 1.6);
  }

  private ringBell(): void {
    if (!this.fsm.is("playing")) return;
    if (this.bellCooldown > 0) {
      if (this.toastEnd - this.uiTime < 0.4) this.showToast(`铃铛冷却中（${this.bellCooldown.toFixed(1)}s）`, "info", 1.0);
      return;
    }
    this.bellCooldown = GAME_CONFIG.bellCooldown;
    this.audio.sfx("bell");
    this.effects.bellWave(this.playerX, this.playerZ);
    const res = this.entities.scareNear(this.playerX, this.playerZ, GAME_CONFIG.bellRadius);
    if (res.scared > 0 || res.stunned > 0) {
      const gained = res.scared * 120 + res.stunned * 45;
      this.score += gained;
      this.surge = Math.min(GAME_CONFIG.surgeCapacity, this.surge + res.scared * 6);
      const parts: string[] = [];
      if (res.scared) parts.push(`吓退 ${res.scared} 只海鸥`);
      if (res.stunned) parts.push(`震翻 ${res.stunned} 只螃蟹`);
      this.showToast(`叮铃！${parts.join("，")}  +${gained}`, "gold", 2.5);
    } else {
      this.showToast("叮铃～ 清脆的车铃声飘过海面", "info", 1.4);
    }
    this.emitSnapshot();
  }

  private onGullReach(g: ThiefGull): boolean {
    if (!this.fsm.is("playing")) return false;
    if (this.surging) {
      this.score += 160 * this.combo;
      this.surge = Math.min(GAME_CONFIG.surgeCapacity, this.surge + 8);
      this.entities.spawnFish(g.x, 1.7, g.z + 2.5, true);
      this.effects.burst(g.x, g.y, g.z, 16, 0xffc83d, "spark");
      this.audio.sfx("scare");
      this.showToast("大嘴威风！海鸥丢盔弃甲", "gold", 1.8);
      return true;
    }
    if (this.invulnerable > 0) return true;
    const stolen = Math.min(this.fish, 6);
    this.fish -= stolen;
    this.fishChain = 0; this.combo = 1; this.comboTimer = 0;
    this.surge = Math.max(0, this.surge - 10);
    this.invulnerable = 1.25;
    this.shake = Math.max(this.shake, 0.28);
    this.audio.sfx("steal");
    this.effects.burst(this.playerX, 2.6 + this.playerY, this.playerZ - 0.5, 18, 0xffffff, "feather");
    this.showToast(stolen > 0 ? `蒙面海鸥偷走了 ${stolen} 条鱼！按 E 提前摇铃` : "海鸥扑了个空！按 E 摇铃赶它们", "warn", 2.6);
    this.emitSnapshot();
    return true;
  }

  private update = (dt: number): void => {
    if (this.disposed) return;
    this.uiTime += dt;

    if (this.pressed.has("KeyM")) this.command("mute");

    if (this.fsm.is("title")) {
      if (this.pressed.has("Space") || this.pressed.has("Enter")) this.startRun();
    } else if (this.fsm.is("playing")) {
      if (this.pressed.has("Escape") || this.pressed.has("KeyP")) {
        this.pressed.clear();
        this.fsm.transition("paused");
        return;
      }
      this.updatePlaying(dt);
    } else if (this.fsm.is("paused")) {
      if (this.pressed.has("Escape") || this.pressed.has("KeyP") || this.pressed.has("Space")) {
        this.pressed.clear();
        this.fsm.transition("playing");
      }
    } else if (this.fsm.is("gameover") || this.fsm.is("victory")) {
      if (this.pressed.has("Space") || this.pressed.has("Enter") || this.pressed.has("KeyR")) {
        this.pressed.clear();
        this.startRun();
      } else if (this.pressed.has("Escape")) {
        this.pressed.clear();
        this.returnToTitle();
      }
      // Post-run coasting scene keeps living behind the results card.
      this.ambientTime += dt;
      if (this.fsm.is("victory")) {
        this.speed = Math.max(0, this.speed - dt * 24);
        this.playerZ -= this.speed * dt;
        this.victoryConfettiTimer -= dt;
        if (this.victoryConfettiTimer <= 0) {
          this.victoryConfettiTimer = 0.34;
          this.effects.burst(this.playerX + (Math.sin(this.ambientTime * 7) * 5), 6, this.playerZ - 5, 10, 0xffc83d, "confetti");
        }
      } else {
        this.speed = Math.max(0, this.speed - dt * 22);
      }
      this.hero.root.position.set(this.playerX, 0, this.playerZ);
      this.hero.update({
        dt, time: this.ambientTime, speed: this.speed, steer: 0, jumpY: 0,
        grounded: true, surging: false, invulnerable: 0, gameover: this.fsm.is("gameover"), title: false, wobble: 0,
      });
      this.entities.update(dt * 0.5, this.ambientTime, this.playerZ, this.playerX, 0, false);
      this.effects.update(dt, this.playerX, this.playerZ, false, this.ambientTime);
    }

    if (this.fsm.is("title")) {
      this.ambientTime += dt;
      // Showcase the pelican genuinely riding along the coast: feet pedal at road speed, scenery streams past.
      const showcaseSpeed = 8.5;
      this.playerZ -= showcaseSpeed * dt;
      this.hero.root.position.set(0, 0, this.playerZ);
      this.hero.root.rotation.y = Math.sin(this.ambientTime * 0.4) * 0.04;
      this.hero.update({
        dt, time: this.ambientTime, speed: showcaseSpeed, steer: Math.sin(this.ambientTime * 0.5) * 0.14,
        jumpY: 0, grounded: true, surging: false, invulnerable: 0, gameover: false, title: true, wobble: 0,
      });
      this.effects.update(dt, 0, this.playerZ, false, this.ambientTime);
    }

    this.pressed.clear();
    this.uiTimer += dt;
    if (this.uiTimer >= 0.085) {
      this.uiTimer = 0;
      this.emitSnapshot();
    }
  };

  private updatePlaying(dt: number): void {
    this.ambientTime += dt;
    this.runTime += dt;
    if (this.invulnerable > 0) this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.wobble > 0) this.wobble = Math.max(0, this.wobble - dt * 1.5);
    if (this.bellCooldown > 0) this.bellCooldown = Math.max(0, this.bellCooldown - dt);
    if (this.damageFlashTime > 0) this.damageFlashTime = Math.max(0, this.damageFlashTime - dt);
    if (this.pickupSfxCooldown > 0) this.pickupSfxCooldown = Math.max(0, this.pickupSfxCooldown - dt);
    if (this.surgeTapTime > 0) this.surgeTapTime = Math.max(0, this.surgeTapTime - dt);
    if (this.puddleSlow > 0) this.puddleSlow = Math.max(0, this.puddleSlow - dt * 5.5);

    if (this.pressed.has("Space")) this.jumpBuffer = 0.16;
    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;
    if (this.pressed.has("KeyE")) this.ringBell();

    const pedal = this.keys.has("KeyW") || this.keys.has("ArrowUp") || this.touch.pedal;
    const brake = this.keys.has("KeyS") || this.keys.has("ArrowDown") || this.touch.brake;
    const left = this.keys.has("KeyA") || this.keys.has("ArrowLeft") || this.touch.left;
    const right = this.keys.has("KeyD") || this.keys.has("ArrowRight") || this.touch.right;
    const surgeHeld = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.touch.surge;

    if (!this.surging && this.surge >= GAME_CONFIG.surgeMinStart && (surgeHeld || this.surgeTapTime > 0)) {
      this.surging = true;
      this.audio.sfx("surge");
      this.showToast("大嘴冲刺！磁吸鱼群，撞碎路障！", "gold", 1.8);
    }
    if (this.surging) {
      this.surge = Math.max(0, this.surge - GAME_CONFIG.surgeDrain * dt);
      if (this.surge <= 0.5 || (this.surgeTapTime <= 0 && !surgeHeld)) {
        this.surging = false;
      }
    }

    let targetSpeed = GAME_CONFIG.cruiseSpeed + (pedal ? GAME_CONFIG.pedalBonus : 0) - (brake ? 7.2 : 0) + (this.surging ? GAME_CONFIG.surgeBonus : 0) - this.puddleSlow;
    targetSpeed = Math.max(4, Math.min(GAME_CONFIG.maxSpeed, targetSpeed));
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * (brake ? 7.5 : 4.2));

    const steerInput = (right ? 1 : 0) - (left ? 1 : 0);
    this.steerSmoothed += (steerInput - this.steerSmoothed) * Math.min(1, dt * 11);
    const wobbleFactor = this.wobble > 0 ? 0.7 + Math.sin(this.ambientTime * 23) * 0.3 : 1;
    this.playerX += this.steerSmoothed * GAME_CONFIG.steerSpeed * (this.surging ? 1.12 : 1) * wobbleFactor * dt;
    if (this.playerX < -GAME_CONFIG.playerXLimit || this.playerX > GAME_CONFIG.playerXLimit) {
      this.playerX = Math.max(-GAME_CONFIG.playerXLimit, Math.min(GAME_CONFIG.playerXLimit, this.playerX));
      this.speed *= 1 - dt * 1.5;
    }

    if (this.jumpBuffer > 0 && this.grounded) {
      this.vy = GAME_CONFIG.jumpVelocity;
      this.grounded = false;
      this.jumpBuffer = 0;
      this.audio.sfx("jump");
      this.effects.burst(this.playerX, 0.2, this.playerZ + 0.6, 8, 0xf4d79a, "water");
    }
    if (!this.grounded) {
      this.vy -= GAME_CONFIG.gravity * dt;
      this.playerY += this.vy * dt;
      if (this.playerY <= 0) {
        this.playerY = 0; this.vy = 0; this.grounded = true;
        this.shake = Math.max(this.shake, 0.08);
        this.effects.burst(this.playerX, 0.12, this.playerZ, 7, 0xf4d79a, "water");
      }
    }

    this.playerZ -= this.speed * dt;
    this.hero.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.hero.root.rotation.y = -this.steerSmoothed * 0.18;
    this.hero.update({
      dt, time: this.ambientTime, speed: this.speed, steer: this.steerSmoothed,
      jumpY: this.playerY, grounded: this.grounded, surging: this.surging,
      invulnerable: this.invulnerable, gameover: false, title: false, wobble: this.wobble,
    });

    this.entities.update(dt, this.runTime, this.playerZ, this.playerX, this.playerY, this.surging);
    this.handleCollisions(dt);
    const gullScared = this.entities.scareTouchingSurge(this.playerX, this.playerZ);
    if (gullScared > 0) {
      this.score += gullScared * 140 * this.combo;
      this.audio.sfx("scare");
      this.effects.burst(this.playerX, 3, this.playerZ - 2, 14, 0xffc83d, "spark");
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) { this.fishChain = 0; this.combo = 1; }
    }

    this.effects.update(dt, this.playerX, this.playerZ, this.surging, this.ambientTime);

    const distance = -this.playerZ;
    if (distance >= GAME_CONFIG.stageLength) {
      this.score += Math.round(this.hearts * 500 + this.surge * 8);
      this.finishRun(true);
    }

    this.audio.updateMotion((this.speed - 10) / 24, this.surging, true);
  }

  private handleCollisions(dt: number): void {
    // Fish magnet + gulp.
    const beakX = this.playerX, beakY = 2.0 + this.playerY * 0.8, beakZ = this.playerZ - 1.25;
    for (let i = 0; i < this.entities.fish.length; i++) {
      const f = this.entities.fish[i];
      if (!f.active) continue;
      const dx = beakX - f.x, dz = beakZ - f.z, dy = beakY - f.y;
      if (this.surging && Math.abs(dz) < 13) {
        const d = Math.hypot(dx, dz);
        if (d < GAME_CONFIG.surgeMagnetRadius) {
          const pull = Math.min(1, dt * 10.5);
          f.x += dx * pull; f.y += dy * pull; f.z += dz * pull;
        }
      }
      const nearZ = Math.abs(f.z - (this.playerZ - 0.45)) < (this.surging ? 1.9 : 1.35);
      const nearX = Math.abs(f.x - this.playerX) < (this.surging ? 1.95 : 1.38);
      const nearY = Math.abs(f.y - (1.45 + this.playerY * 0.65)) < (this.surging ? 2.2 : 1.62);
      if (nearZ && nearX && nearY) {
        const gold = f.gold;
        this.entities.removeFish(i);
        this.fish++;
        this.fishChain += gold ? 2 : 1;
        this.combo = Math.min(5, 1 + Math.floor(this.fishChain / 5));
        this.comboTimer = 3.1;
        this.surge = Math.min(GAME_CONFIG.surgeCapacity, this.surge + (gold ? 18 : 5.5));
        this.score += Math.round((gold ? 120 : 28) * this.combo * (this.surging ? 1.5 : 1));
        this.hero.triggerChomp();
        this.effects.burst(f.x, f.y, f.z, gold ? 12 : 5, gold ? 0xffc83d : 0x9ef6ff, "spark");
        if (this.pickupSfxCooldown <= 0) {
          this.audio.sfx(gold ? "gold" : "pickup");
          this.pickupSfxCooldown = 0.05;
        }
      }
    }

    // Obstacles: puddles slow you, solids hurt unless jumped or surged through.
    for (const o of this.entities.obstacles) {
      if (!o.active || o.flyTime > 0) continue;
      const dz = Math.abs(o.z - this.playerZ);
      if (o.kind === "puddle") {
        if (dz < 1.45 && Math.abs(o.x - this.playerX) < o.halfW + 0.25 && this.playerY < 0.22 && o.cooldown <= 0) {
          o.cooldown = 3;
          this.puddleSlow = 7.2;
          this.wobble = 1.25;
          this.shake = Math.max(this.shake, 0.18);
          this.audio.sfx("splash");
          this.effects.burst(this.playerX, 0.15, this.playerZ - 0.8, 24, 0x7eeaf2, "water");
          this.showToast("哗啦！压过水洼减速了，下次按空格跳过去", "warn", 2.1);
        }
        continue;
      }
      if (dz > 1.35 + (o.kind === "crate" ? 0.2 : 0)) continue;
      const overlapX = Math.abs(o.x - this.playerX) < o.halfW + 0.58;
      if (!overlapX) continue;
      if (this.playerY >= o.height - 0.1) {
        if (!o.jumped) {
          o.jumped = true;
          this.score += 90 * this.combo;
          this.effects.burst(this.playerX, this.playerY + 0.3, this.playerZ, 6, 0xffffff, "spark");
        }
        continue;
      }
      if (this.surging) {
        this.smashObstacle(o);
      } else if (this.invulnerable <= 0) {
        this.damagePlayer(o);
        if (!this.fsm.is("playing")) return;
      } else {
        this.entities.knockObstacle(o, this.playerX, 0.8);
      }
    }
  }

  private smashObstacle(o: ObstacleSlot): void {
    this.entities.knockObstacle(o, this.playerX, 1.45);
    this.smashed++;
    this.fishChain += 2;
    this.combo = Math.min(5, 1 + Math.floor(this.fishChain / 5));
    this.comboTimer = 3.1;
    const pts = 150 * this.combo;
    this.score += pts;
    this.surge = Math.min(GAME_CONFIG.surgeCapacity, this.surge + 3);
    this.shake = Math.max(this.shake, 0.3);
    this.audio.sfx("smash");
    this.effects.burst(o.x, 1, o.z, 22, o.kind === "crab" ? 0xef5d47 : 0xffc83d, "spark");
    this.hero.triggerChomp();
    this.showToast(`大嘴开路！粉碎${o.kind === "crab" ? "螃蟹" : "路障"} +${pts}`, "gold", 1.2);
  }

  private damagePlayer(o: ObstacleSlot): void {
    this.hearts--;
    this.invulnerable = 1.85;
    this.speed *= 0.42;
    this.puddleSlow = 3.2;
    this.wobble = 1.4;
    this.combo = 1; this.fishChain = 0; this.comboTimer = 0;
    this.shake = 0.65;
    this.damageFlashTime = 0.48;
    this.entities.knockObstacle(o, this.playerX, 1.15);
    this.audio.sfx("hit");
    this.effects.burst(this.playerX, 2.2 + this.playerY, this.playerZ, 26, 0xfff6df, "feather");
    const label = o.kind === "crate" ? "撞上水果木箱" : o.kind === "crab" ? "被横冲直撞的螃蟹夹到车轮" : "撞上路障";
    if (this.hearts <= 0) {
      this.finishRun(false, `${label}，车轮彻底罢工了！`);
    } else {
      this.showToast(`${label}！还剩 ${this.hearts} 颗爱心`, "warn", 2.2);
    }
  }

  private render = (alpha: number): void => {
    if (this.disposed) return;
    void alpha;
    const dtRender = Math.min(0.1, this.loopDeltaEstimate());
    this.fpsFrames++;
    this.fpsTimer += dtRender;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0; this.fpsTimer = 0;
      if (!this.noAutoQuality && this.fsm.is("playing") && this.quality === "high") {
        if (this.fps < 32) this.lowFpsSeconds += 0.5; else this.lowFpsSeconds = 0;
        if (this.lowFpsSeconds >= 4) { this.quality = "low"; this.applyQuality(true); this.lowFpsSeconds = 0; }
      }
    }

    this.updateCamera(dtRender);
    this.world.update(this.playerZ, this.ambientTime, this.camera.position);
    if (this.fsm.is("playing")) this.audio.updateMusic(this.surging, true);

    this.renderer.render(this.scene, this.camera);
    this.lastRenderCalls = this.renderer.info.render.calls;
    this.lastRenderTriangles = this.renderer.info.render.triangles;
    window.__GAME_READY__ = true;
  };

  private lastFrameStamp = performance.now();
  private loopDeltaEstimate(): number {
    const now = performance.now();
    const d = Math.max(1 / 240, (now - this.lastFrameStamp) / 1000);
    this.lastFrameStamp = now;
    return d;
  }

  private updateCamera(dt: number): void {
    const state = this.fsm.state;
    if (state === "title") {
      const t = this.ambientTime;
      if (this.camera.aspect < 0.8) {
        this.camTargetPos.set(14 + Math.sin(t * 0.2) * 0.5, 4.0, this.playerZ - 10);
        this.camTargetLook.set(0.55, -1.2, this.playerZ - 0.7);
        this.camera.fov += (40 - this.camera.fov) * Math.min(1, dt * 5);
      } else {
        this.camTargetPos.set(7.65 + Math.sin(t * 0.22) * 0.42, 2.62 + Math.sin(t * 0.35) * 0.1, this.playerZ - 3.55 + Math.cos(t * 0.2) * 0.25);
        this.camTargetLook.set(1.02, 1.92, this.playerZ + 0.32);
        this.camera.fov += (36 - this.camera.fov) * Math.min(1, dt * 5);
      }
    } else if (state === "gameover") {
      this.camTargetPos.set(this.playerX + 4.6, 3.6, this.playerZ + 6.4);
      this.camTargetLook.set(this.playerX, 1.1, this.playerZ);
      this.camera.fov += (50 - this.camera.fov) * Math.min(1, dt * 3);
    } else if (state === "victory") {
      this.camTargetPos.set(this.playerX - 11.5, 3.8, this.playerZ - 3.2);
      this.camTargetLook.set(this.playerX + 6.0, 2.4, this.playerZ - 4.6);
      this.camera.fov += (42 - this.camera.fov) * Math.min(1, dt * 4);
    } else {
      const portraitBoost = window.innerWidth < 700 ? 1.5 : 0;
      const sideOffset = portraitBoost > 0 ? 0.85 : 2.75;
      this.camTargetPos.set(
        this.playerX + sideOffset + this.steerSmoothed * 0.8,
        4.3 + this.playerY * 0.25 + portraitBoost * 0.5,
        this.playerZ + 8.8 + portraitBoost,
      );
      this.camTargetLook.set(this.playerX + (portraitBoost > 0 ? 0.35 : 0.15) + this.steerSmoothed * 0.65, 1.85 + this.playerY * 0.2, this.playerZ - 10);
      const targetFov = (this.surging ? 68 : 57 + (this.speed - 15) * 0.35) + (window.innerWidth < 700 ? 8 : 0);
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 5);
    }
    this.camera.updateProjectionMatrix();
    if (state === "title") {
      // Rigid relative follow: lerping absolute positions while the bike moves forward causes permanent camera lag.
      this.camPos.copy(this.camTargetPos);
      this.camLook.copy(this.camTargetLook);
    } else {
      const smooth = Math.min(1, dt * (state === "playing" || state === "paused" ? 7.5 : 2.6));
      this.camPos.lerp(this.camTargetPos, smooth);
      this.camLook.lerp(this.camTargetLook, smooth);
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.8);
    const s = this.fsm.is("paused") ? 0 : this.shake;
    this.camera.position.set(
      this.camPos.x + Math.sin(this.ambientTime * 71) * s * 0.35,
      this.camPos.y + Math.cos(this.ambientTime * 83) * s * 0.28,
      this.camPos.z,
    );
    this.camera.lookAt(this.camLook);
  }

  private tutorialText(): { text: string; step: number } {
    if (this.tutorialOverrideUntil > this.uiTime) return { text: this.tutorialOverride, step: 9 };
    const d = -this.playerZ;
    if (d < 78) return { text: "W 加速踩踏 · A / D 左右转向，顺着鱼群骑", step: 0 };
    if (d < 168) return { text: "前方路障！按 空格 跳过去，或走旁边的空车道", step: 1 };
    if (d < 285) return { text: "鱼力已备好：按住 Shift 大嘴冲刺，自动吸鱼还能破障", step: 2 };
    if (d < 395) return { text: "蒙面海鸥出没！按 E 摇铃驱赶，铃声还能震翻螃蟹", step: 3 };
    if (this.hearts <= 1) return { text: "只剩最后一颗爱心了！稳住方向，优先避开路障与木箱", step: 4 };
    if (this.surge >= 75) return { text: "鱼力充沛！按 Shift 开启大嘴冲刺，一口气吞下整片鱼群", step: 5 };
    return { text: `顺风骑行中 · 距离灯塔还有 ${Math.max(0, Math.round(GAME_CONFIG.stageLength - d))} 米`, step: 6 };
  }

  private buildSnapshot(): HudSnapshot {
    const tut = this.tutorialText();
    const activeToast = this.toastEnd > this.uiTime;
    return {
      state: this.fsm.state,
      score: this.score,
      bestScore: Math.max(this.save.bestScore, this.score),
      bestTime: this.save.bestTime,
      totalFishBank: this.save.totalFish,
      fish: this.fish,
      hearts: Math.max(0, this.hearts),
      maxHearts: GAME_CONFIG.maxHearts,
      speedKmh: Math.round(this.speed * 3.6),
      distance: Math.max(0, Math.min(GAME_CONFIG.stageLength, -this.playerZ)),
      stageLength: GAME_CONFIG.stageLength,
      progress: Math.max(0, Math.min(1, -this.playerZ / GAME_CONFIG.stageLength)),
      surge: this.surge,
      surging: this.surging,
      bellCooldown: this.bellCooldown,
      bellCooldownMax: GAME_CONFIG.bellCooldown,
      combo: this.combo,
      comboTimer: this.comboTimer,
      muted: this.audio.muted,
      quality: this.quality,
      time: this.runTime,
      toast: activeToast ? this.toast : "",
      toastTone: this.toastTone,
      toastRemaining: activeToast ? this.toastEnd - this.uiTime : 0,
      damageFlash: Math.min(1, this.damageFlashTime / 0.48),
      isNewBest: this.isNewBest,
      smashed: this.smashed,
      tutorial: tut.text,
      tutorialStep: tut.step,
      cause: this.cause,
      fps: this.fps,
      drawCalls: this.lastRenderCalls,
      triangles: this.lastRenderTriangles,
    };
  }

  private emitSnapshot(): void {
    if (this.disposed) return;
    this.snapshot = this.buildSnapshot();
    for (const fn of this.listeners) fn();
  }

  private installDebug(): void {
    window.__gameProbe = () => ({ x: this.playerX, y: this.playerY, z: this.playerZ });
    window.__pelicanDebug = {
      state: () => this.snapshot,
      win: () => {
        if (!this.fsm.is("playing")) this.startRun();
        this.playerZ = -GAME_CONFIG.stageLength + 1.2;
        this.speed = 26;
        this.hero.root.position.set(this.playerX, this.playerY, this.playerZ);
      },
      gameOver: () => {
        if (!this.fsm.is("playing")) this.startRun();
        this.hearts = 1;
        this.damagePlayer({ x: this.playerX, z: this.playerZ, kind: "crate" } as ObstacleSlot);
      },
      busy: () => {
        if (!this.fsm.is("playing")) this.startRun();
        this.playerZ = -860;
        this.entities.reset(this.playerZ);
        this.hero.root.position.set(this.playerX, this.playerY, this.playerZ);
        this.score = 6840; this.fish = 52; this.combo = 4; this.fishChain = 17; this.comboTimer = 3;
        this.surge = 100;
        for (let i = 0; i < 5; i++) {
          this.entities.spawnObstacle(i % 2 ? "crate" : "barrier", (i % 3 - 1) * 4.7, this.playerZ - 16 - i * 12);
          this.entities.spawnObstacle("crab", (i % 2 ? -2.5 : 2.8), this.playerZ - 24 - i * 13);
          this.entities.spawnFish(-4 + i * 2, 1.5 + (i % 2) * 0.8, this.playerZ - 12 - i * 7, i % 2 === 0);
        }
        for (let i = 0; i < 4; i++) {
          this.entities.spawnGull(this.playerX + (i - 1.5) * 2.6, this.playerZ - 18 - (i % 2) * 9);
        }
        this.requestSurgeBurst();
        this.effects.burst(this.playerX, 2.5, this.playerZ - 4, 30, 0xffc83d, "spark");
      },
      spawnObstacle: (kind: ObstacleKind, aheadDistance = 9) => {
        this.entities.spawnObstacle(kind, this.playerX, this.playerZ - aheadDistance);
      },
      spawnGull: (aheadDistance = 14) => {
        this.entities.spawnGull(this.playerX, this.playerZ - aheadDistance);
      },
      teleport: (distance: number) => {
        this.playerZ = -Math.max(0, Math.min(GAME_CONFIG.stageLength - 20, distance));
        this.entities.reset(this.playerZ);
        this.hero.root.position.set(this.playerX, this.playerY, this.playerZ);
      },
      pedals: () => this.hero.pedalMetrics(),
      metrics: () => {
        let fishActive = 0, obstaclesActive = 0;
        for (const f of this.entities.fish) if (f.active) fishActive++;
        for (const o of this.entities.obstacles) if (o.active) obstaclesActive++;
        return { renderer: this.rendererName, calls: this.lastRenderCalls, triangles: this.lastRenderTriangles, fps: this.fps, fishActive, obstaclesActive };
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    this.persistRunSettings();
    this.unsubFsm();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("contextmenu", this.onContextMenu);
    this.audio.dispose();
    this.hero.dispose(this.scene);
    this.entities.dispose();
    this.world.dispose();
    this.effects.dispose();
    this.renderer.dispose();
    this.listeners.clear();
    delete window.__gameProbe;
    delete window.__pelicanDebug;
    window.__GAME_READY__ = false;
  }
}
