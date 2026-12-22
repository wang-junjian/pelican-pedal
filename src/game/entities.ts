import * as THREE from "three";
import { GAME_CONFIG, PALETTE } from "./config";
import { createBarrierGeometry, createCrabGeometry, createCrateGeometry, createFishGeometry, createPuddleGeometry, conePart, mergeParts, sphPart, boxPart } from "./geometry";
import { mulberry32 } from "./prng";

export type ObstacleKind = "barrier" | "crate" | "crab" | "puddle";

export interface ObstacleSlot {
  active: boolean;
  kind: ObstacleKind;
  group: THREE.Group;
  meshes: Record<ObstacleKind, THREE.Mesh>;
  x: number; z: number; y: number;
  homeX: number; range: number; freq: number; phase: number;
  halfW: number; height: number;
  vx: number; vy: number; vz: number;
  flyTime: number;
  stun: number;
  cooldown: number;
  jumped: boolean;
}

export interface FishSlot {
  active: boolean;
  gold: boolean;
  x: number; y: number; z: number;
  phase: number;
}

export interface ThiefGull {
  active: boolean;
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  x: number; y: number; z: number;
  homeX: number; homeY: number; homeZ: number;
  phase: number;
  state: 0 | 1 | 2; // 0 hover, 1 dive, 2 fleeing
  timer: number;
}

const MAX_OBSTACLES = 56;
const MAX_FISH = 160;
const MAX_GULLS = 12;
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

export class EntityWorld {
  readonly obstacles: ObstacleSlot[] = [];
  readonly fish: FishSlot[] = [];
  readonly gulls: ThiefGull[] = [];
  private fishMesh: THREE.InstancedMesh;
  private scene: THREE.Scene;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private rng = mulberry32(202607);
  private obsCursor = 0;
  private fishCursor = 0;
  private gullCursor = 0;
  private nextPatternZ = -28;
  private patternIndex = 0;
  private previewMode = false;
  private onGullReach: (g: ThiefGull) => boolean;

  constructor(scene: THREE.Scene, onGullReach: (g: ThiefGull) => boolean) {
    this.scene = scene;
    this.onGullReach = onGullReach;

    const fishGeo = createFishGeometry();
    this.geometries.push(fishGeo);
    const fishMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.28, emissive: 0x183b42, emissiveIntensity: 0.15 });
    this.materials.push(fishMat);
    this.fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, MAX_FISH);
    this.fishMesh.castShadow = true;
    this.fishMesh.frustumCulled = false;
    scene.add(this.fishMesh);

    for (let i = 0; i < MAX_FISH; i++) {
      this.fish.push({ active: false, gold: false, x: 0, y: 0, z: 0, phase: i * 0.73 });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.fishMesh.setMatrixAt(i, _dummy.matrix);
      this.fishMesh.setColorAt(i, _col.setHex(0xffffff));
    }

    const geoBarrier = createBarrierGeometry();
    const geoCrate = createCrateGeometry();
    const geoCrab = createCrabGeometry();
    const geoPuddle = createPuddleGeometry();
    this.geometries.push(geoBarrier, geoCrate, geoCrab, geoPuddle);
    const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    const puddleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.88 });
    this.materials.push(solidMat, puddleMat);

    for (let i = 0; i < MAX_OBSTACLES; i++) {
      const group = new THREE.Group();
      const meshes = {
        barrier: new THREE.Mesh(geoBarrier, solidMat),
        crate: new THREE.Mesh(geoCrate, solidMat),
        crab: new THREE.Mesh(geoCrab, solidMat),
        puddle: new THREE.Mesh(geoPuddle, puddleMat),
      };
      for (const k of Object.keys(meshes) as ObstacleKind[]) {
        meshes[k].castShadow = k !== "puddle";
        meshes[k].receiveShadow = true;
        meshes[k].visible = false;
        group.add(meshes[k]);
      }
      group.visible = false;
      scene.add(group);
      this.obstacles.push({
        active: false, kind: "barrier", group, meshes,
        x: 0, z: 0, y: 0, homeX: 0, range: 0, freq: 1, phase: i,
        halfW: 1, height: 1, vx: 0, vy: 0, vz: 0, flyTime: 0, stun: 0, cooldown: 0, jumped: false,
      });
    }

    // Bandit gulls with navy masks and articulated gray-tipped wings.
    const bodyGeo = mergeParts([
      sphPart(0.45, 0xfafcff, 0, 0, 0, 0.85, 0.75, 1.35),
      sphPart(0.3, 0xffffff, 0, 0.22, -0.45),
      conePart(0.11, 0.38, PALETTE.beak, 0, 0.18, -0.78, -Math.PI / 2, 0, 0, 8),
      boxPart(0.56, 0.11, 0.16, PALETTE.navy, 0, 0.3, -0.62),
      sphPart(0.045, 0x111a24, -0.26, 0.32, -0.68),
      sphPart(0.045, 0x111a24, 0.26, 0.32, -0.68),
      conePart(0.22, 0.45, 0x7d8e99, 0, 0.04, 0.65, Math.PI / 2, 0, 0, 4),
    ]);
    const wingGeoL = mergeParts([
      boxPart(1.15, 0.08, 0.42, 0xf3f6f8, -0.55, 0, 0.05),
      boxPart(0.42, 0.09, 0.4, 0x6c7d8c, -1.12, 0, 0.08),
    ]);
    const wingGeoR = mergeParts([
      boxPart(1.15, 0.08, 0.42, 0xf3f6f8, 0.55, 0, 0.05),
      boxPart(0.42, 0.09, 0.4, 0x6c7d8c, 1.12, 0, 0.08),
    ]);
    this.geometries.push(bodyGeo, wingGeoL, wingGeoR);
    const gullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    this.materials.push(gullMat);
    for (let i = 0; i < MAX_GULLS; i++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, gullMat);
      body.castShadow = true;
      const leftWing = new THREE.Mesh(wingGeoL, gullMat);
      const rightWing = new THREE.Mesh(wingGeoR, gullMat);
      leftWing.position.set(-0.25, 0.12, 0);
      rightWing.position.set(0.25, 0.12, 0);
      group.add(body, leftWing, rightWing);
      group.visible = false;
      scene.add(group);
      this.gulls.push({ active: false, group, leftWing, rightWing, x: 0, y: 3, z: 0, homeX: 0, homeY: 3.2, homeZ: 0, phase: i * 1.7, state: 0, timer: 0 });
    }
  }

  setPreviewMode(hidden: boolean): void {
    this.previewMode = hidden;
    this.fishMesh.visible = !hidden;
    for (const o of this.obstacles) o.group.visible = !hidden && o.active;
    for (const g of this.gulls) g.group.visible = !hidden && g.active;
  }

  reset(playerZ = 0): void {
    for (let i = 0; i < MAX_OBSTACLES; i++) this.deactivateObstacle(this.obstacles[i]);
    for (let i = 0; i < MAX_FISH; i++) this.hideFish(i);
    for (const g of this.gulls) { g.active = false; g.group.visible = false; }
    this.fishMesh.instanceMatrix.needsUpdate = true;
    if (this.fishMesh.instanceColor) this.fishMesh.instanceColor.needsUpdate = true;
    this.rng = mulberry32(202607);
    this.obsCursor = this.fishCursor = this.gullCursor = 0;
    this.nextPatternZ = playerZ - 28;
    this.patternIndex = 0;
    this.spawnAhead(playerZ);
    this.update(0, 0, playerZ, 0, 0, false);
  }

  spawnFish(x: number, y: number, z: number, gold = false): void {
    let idx = -1;
    for (let n = 0; n < MAX_FISH; n++) {
      const i = (this.fishCursor + n) % MAX_FISH;
      if (!this.fish[i].active) { idx = i; break; }
    }
    if (idx < 0) return;
    this.fishCursor = (idx + 1) % MAX_FISH;
    const f = this.fish[idx];
    f.active = true; f.gold = gold; f.x = x; f.y = y; f.z = z;
    this.fishMesh.setColorAt(idx, _col.setHex(gold ? 0xffc52e : 0xc4f4ff));
    if (this.fishMesh.instanceColor) this.fishMesh.instanceColor.needsUpdate = true;
  }

  private fishLine(x: number, z: number, count: number, step = 3.4, goldLast = false): void {
    for (let i = 0; i < count; i++) this.spawnFish(x, 1.15 + (goldLast && i === count - 1 ? 0.6 : 0), z - i * step, goldLast && i === count - 1);
  }

  private fishArc(x: number, z: number, count = 7, peak = 3.0, goldCenter = true): void {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const y = 1.2 + Math.sin(t * Math.PI) * (peak - 1.2);
      this.spawnFish(x, y, z + (t - 0.5) * (count - 1) * 2.6, goldCenter && i === Math.floor(count / 2));
    }
  }

  spawnObstacle(kind: ObstacleKind, x: number, z: number): ObstacleSlot | null {
    let slot: ObstacleSlot | null = null;
    for (let n = 0; n < MAX_OBSTACLES; n++) {
      const s = this.obstacles[(this.obsCursor + n) % MAX_OBSTACLES];
      if (!s.active) { slot = s; this.obsCursor = (this.obsCursor + n + 1) % MAX_OBSTACLES; break; }
    }
    if (!slot) return null;
    for (const k of Object.keys(slot.meshes) as ObstacleKind[]) slot.meshes[k].visible = k === kind;
    slot.active = true; slot.kind = kind;
    slot.x = x; slot.homeX = x; slot.z = z; slot.y = 0;
    slot.range = kind === "crab" ? 2.1 + this.rng() * 1.6 : 0;
    slot.freq = 1.1 + this.rng() * 0.75;
    slot.phase = this.rng() * 6.28;
    slot.halfW = kind === "barrier" ? 1.42 : kind === "crate" ? 1.15 : kind === "crab" ? 1.2 : 1.5;
    slot.height = kind === "barrier" ? 1.15 : kind === "crate" ? 1.82 : kind === "crab" ? 0.95 : 0.08;
    slot.vx = slot.vy = slot.vz = slot.flyTime = slot.stun = slot.cooldown = 0;
    slot.jumped = false;
    slot.group.position.set(x, 0, z);
    slot.group.rotation.set(0, kind === "crab" ? Math.PI : 0, 0);
    slot.group.visible = true;
    return slot;
  }

  spawnGull(x: number, z: number): void {
    const g = this.gulls[this.gullCursor];
    this.gullCursor = (this.gullCursor + 1) % MAX_GULLS;
    g.active = true; g.state = 0; g.timer = 0;
    g.x = g.homeX = x; g.y = g.homeY = 3.3 + this.rng() * 0.8; g.z = g.homeZ = z;
    g.group.position.set(x, g.y, z);
    g.group.rotation.set(0, 0, 0);
    g.group.visible = true;
  }

  private spawnPattern(z: number, index: number): number {
    const d = Math.min(1, Math.max(0, -z / GAME_CONFIG.stageLength));
    const r = this.rng();
    if (index === 0) {
      this.fishLine(0, z, 7, 3.4, true);
      return 42;
    }
    if (index === 1) {
      this.spawnObstacle("barrier", -3.4, z);
      this.fishArc(-3.4, z, 7, 3.0);
      this.fishLine(3.8, z + 4, 6);
      return 44;
    }
    if (index === 2) {
      this.spawnObstacle("puddle", 2.6, z);
      this.spawnObstacle("puddle", -4.6, z - 7);
      this.fishLine(-0.6, z + 4, 7);
      return 44;
    }
    if (index === 3) {
      this.spawnObstacle("crab", -3.2, z);
      this.fishLine(4.6, z + 4, 6, 3.3, true);
      this.spawnFish(-3.2, 2.7, z - 3, true);
      return 42;
    }
    if (index === 4) {
      this.fishLine(-2.2, z + 3, 4);
      this.fishLine(2.2, z + 3, 4);
      this.spawnGull(-2.2, z - 4);
      this.spawnGull(0, z - 8);
      this.spawnGull(2.2, z - 4);
      return 46;
    }
    if (index === 5) {
      this.spawnObstacle("crate", 0, z);
      this.spawnObstacle("barrier", 5.1, z - 2);
      this.fishLine(-4.8, z + 5, 7, 3.2, true);
      return 44;
    }

    const lanes = [-4.8, 0, 4.8];
    const kindRoll = Math.floor(r * 8);
    if (kindRoll === 0) {
      // One free corridor, other two lanes carry obstacles.
      const free = Math.floor(this.rng() * 3);
      for (let i = 0; i < 3; i++) {
        if (i !== free) this.spawnObstacle(i % 2 ? "crate" : "barrier", lanes[i], z - (i === 2 ? 2 : 0));
      }
      this.fishLine(lanes[free], z + 5, 7, 3.1, true);
    } else if (kindRoll === 1) {
      // Slalom with golden fish on the racing line.
      const side = this.rng() > 0.5 ? 1 : -1;
      this.spawnObstacle("crate", side * 4.6, z);
      this.spawnObstacle("barrier", -side * 4.6, z - 13);
      this.fishLine(-side * 4.5, z + 2, 3);
      this.fishLine(0, z - 5, 3);
      this.fishLine(side * 4.5, z - 14, 3, 3, true);
    } else if (kindRoll === 2) {
      // Jump over a barrier with a high fish arc, bypass lane open.
      const x = (Math.floor(this.rng() * 3) - 1) * 4.6;
      this.spawnObstacle(this.rng() > 0.5 ? "crate" : "barrier", x, z);
      this.fishArc(x, z, 7, 3.25);
      this.spawnObstacle("puddle", -x * 0.8, z - 13);
    } else if (kindRoll === 3) {
      // Crab crossfire.
      this.spawnObstacle("crab", -3.4, z);
      this.spawnObstacle("crab", 3.6, z - 10);
      if (d > 0.5) this.spawnObstacle("puddle", 0, z - 5);
      this.fishLine(5.5 * (this.rng() > 0.5 ? 1 : -1), z + 3, 5, 3.2);
      this.spawnFish(0, 2.4, z - 5, true);
    } else if (kindRoll === 4) {
      // Gull picnic: rich fish school guarded by bandits.
      for (let row = 0; row < 3; row++) {
        this.fishLine(-2.4 + row * 2.4, z - row * 4, 2, 3.2, row === 1);
      }
      this.spawnGull(-2.4, z - 6);
      this.spawnGull(0.2, z - 10);
      this.spawnGull(2.4, z - 6);
    } else if (kindRoll === 5) {
      // Puddle weave.
      this.spawnObstacle("puddle", -3.8, z);
      this.spawnObstacle("puddle", 3.4, z - 8);
      if (d > 0.35) this.spawnObstacle("puddle", -2.5, z - 16);
      this.fishArc(2.6, z + 1, 5, 2.7, false);
      this.fishLine(-3.4, z - 8, 4, 3);
    } else if (kindRoll === 6) {
      // Barrier gates with generous gaps.
      this.spawnObstacle("barrier", -5.4, z);
      this.spawnObstacle("barrier", 0.2, z);
      this.fishLine(4.9, z + 4, 7, 3.1, true);
      this.fishArc(0.2, z, 5, 3.1, false);
    } else {
      // Mixed rhythm.
      this.spawnObstacle("crab", 0, z);
      this.spawnObstacle("crate", -5.2, z - 11);
      this.fishLine(4.8, z + 4, 4);
      this.fishArc(-2.2, z - 11, 5, 2.8, false);
      if (d > 0.65) this.spawnGull(3.6, z - 14);
    }
    return 35 - d * 5 + this.rng() * 7;
  }

  spawnAhead(playerZ: number): void {
    let guard = 0;
    while (this.nextPatternZ > playerZ - GAME_CONFIG.viewAhead && guard++ < 24) {
      const z = this.nextPatternZ;
      if (z > -GAME_CONFIG.stageLength + 36) {
        const spacing = this.spawnPattern(z, this.patternIndex++);
        this.nextPatternZ = z - spacing;
      } else {
        // Final victory straightaway is an inviting fish corridor.
        this.fishLine(0, z, 6, 3.2, true);
        this.nextPatternZ = z - 34;
      }
    }
  }

  knockObstacle(o: ObstacleSlot, playerX: number, power = 1): void {
    o.vx = (o.x >= playerX ? 1 : -1) * (6 + this.rng() * 5) * power;
    o.vz = (-8 - this.rng() * 8) * power;
    o.vy = (8 + this.rng() * 5) * power;
    o.flyTime = 0.001;
  }

  scareNear(playerX: number, playerZ: number, radius: number): { scared: number; stunned: number } {
    let scared = 0, stunned = 0;
    for (const g of this.gulls) {
      if (!g.active || g.state === 2) continue;
      const d = Math.hypot(g.x - playerX, g.z - (playerZ - 6));
      if (d < radius) {
        g.state = 2; g.timer = 0;
        scared++;
        for (let i = 0; i < 3; i++) {
          this.spawnFish(g.x + (i - 1) * 1.2, 1.5 + i * 0.35, g.z + 2.5 + i * 1.8, i === 1);
        }
      }
    }
    for (const o of this.obstacles) {
      if (!o.active || o.kind !== "crab" || o.flyTime > 0) continue;
      if (Math.hypot(o.x - playerX, o.z - playerZ) < radius) {
        o.stun = 2.8;
        stunned++;
      }
    }
    return { scared, stunned };
  }

  private deactivateObstacle(o: ObstacleSlot): void {
    o.active = false;
    o.group.visible = false;
  }

  private hideFish(i: number): void {
    this.fish[i].active = false;
    _dummy.position.set(0, -100, 0);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.setScalar(0);
    _dummy.updateMatrix();
    this.fishMesh.setMatrixAt(i, _dummy.matrix);
  }

  removeFish(i: number): void { this.hideFish(i); }

  update(dt: number, time: number, playerZ: number, playerX: number, playerY: number, surging: boolean): void {
    if (this.previewMode) return;
    this.spawnAhead(playerZ);

    for (let i = 0; i < MAX_FISH; i++) {
      const f = this.fish[i];
      if (!f.active) continue;
      if (f.z > playerZ + 24) { this.hideFish(i); continue; }
      _dummy.position.set(f.x, f.y + Math.sin(time * 3.6 + f.phase) * 0.14, f.z);
      _dummy.rotation.set(0, Math.sin(time * 1.8 + f.phase) * 0.35 + (f.gold ? time * 1.8 : 0), Math.sin(time * 3 + f.phase) * 0.12);
      _dummy.scale.setScalar(f.gold ? 1.38 : 1.08);
      _dummy.updateMatrix();
      this.fishMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.fishMesh.instanceMatrix.needsUpdate = true;

    for (const o of this.obstacles) {
      if (!o.active) continue;
      if (o.cooldown > 0) o.cooldown -= dt;
      if (o.flyTime > 0) {
        o.flyTime += dt;
        o.vy -= 25 * dt;
        o.x += o.vx * dt; o.z += o.vz * dt; o.y += o.vy * dt;
        o.group.position.set(o.x, o.y, o.z);
        o.group.rotation.x += dt * 6.5;
        o.group.rotation.z += dt * 4.2;
        if (o.flyTime > 1.5) this.deactivateObstacle(o);
        continue;
      }
      if (o.z > playerZ + 26) { this.deactivateObstacle(o); continue; }
      if (o.kind === "crab") {
        if (o.stun > 0) {
          o.stun -= dt;
          o.group.position.set(o.x, 0.35, o.z);
          o.group.rotation.set(Math.PI * 0.92, Math.PI, Math.sin(time * 18) * 0.08);
        } else {
          const minX = Math.max(-6.4, o.homeX - o.range), maxX = Math.min(6.4, o.homeX + o.range);
          o.x = (minX + maxX) * 0.5 + Math.sin(time * o.freq + o.phase) * ((maxX - minX) * 0.5);
          o.group.position.set(o.x, Math.abs(Math.sin(time * 13 + o.phase)) * 0.08, o.z);
          o.group.rotation.set(0, Math.PI + Math.cos(time * o.freq + o.phase) * 0.22, Math.sin(time * 13 + o.phase) * 0.08);
        }
      }
    }

    for (const g of this.gulls) {
      if (!g.active) continue;
      g.timer += dt;
      const flap = Math.sin(time * (g.state === 0 ? 11 : 19) + g.phase) * 0.58;
      g.leftWing.rotation.z = flap;
      g.rightWing.rotation.z = -flap;
      if (g.state === 0) {
        g.x = g.homeX + Math.sin(time * 1.4 + g.phase) * 0.55;
        g.y = g.homeY + Math.sin(time * 2.3 + g.phase) * 0.3;
        g.z = g.homeZ + Math.cos(time * 1.2 + g.phase) * 0.4;
        g.group.rotation.set(0.12, Math.sin(time + g.phase) * 0.25, 0);
        if (g.timer >= 0 && playerZ - g.z < 15 && playerZ - g.z > -4) g.state = 1;
      } else if (g.state === 1) {
        const tx = playerX, ty = 2.0 + playerY, tz = playerZ - 0.4;
        const dx = tx - g.x, dy = ty - g.y, dz = tz - g.z;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const spd = surging ? 3 : 13.5;
        g.x += (dx / dist) * spd * dt; g.y += (dy / dist) * spd * dt; g.z += (dz / dist) * spd * dt;
        g.group.rotation.set(0.35, 0, Math.sin(time * 15) * 0.18);
        if (dist < 1.55) {
          const stolen = this.onGullReach(g);
          if (stolen) {
            g.state = 2; g.timer = 0;
          } else if (surging) {
            this.scareOne(g);
          } else {
            g.state = 0; g.timer = -3.5; // brief recovery cooldown before another dive
          }
        }
      } else {
        g.x += (g.x >= playerX ? 1 : -1) * dt * 9;
        g.y += dt * 9;
        g.z -= dt * 5;
        g.group.rotation.set(-0.35, 0, Math.sin(time * 12) * 0.2);
      }
      g.group.position.set(g.x, g.y, g.z);
      if (g.timer > 5.5 || g.y > 22 || g.z > playerZ + 28) { g.active = false; g.group.visible = false; }
    }
  }

  private scareOne(g: ThiefGull): void {
    g.state = 2; g.timer = 0;
    this.spawnFish(g.x, 1.8, g.z + 2, true);
  }

  /** Surging close to a gull scares it without needing the bell. */
  scareTouchingSurge(playerX: number, playerZ: number): number {
    let n = 0;
    for (const g of this.gulls) {
      if (!g.active || g.state === 2) continue;
      if (Math.hypot(g.x - playerX, g.z - playerZ) < 3.2) {
        this.scareOne(g);
        n++;
      }
    }
    return n;
  }

  dispose(): void {
    for (const o of this.obstacles) this.scene.remove(o.group);
    for (const g of this.gulls) this.scene.remove(g.group);
    this.scene.remove(this.fishMesh);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
