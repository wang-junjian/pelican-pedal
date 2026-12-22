import * as THREE from "three";
import { mulberry32 } from "./prng";

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  size: number; gravity: number;
  rx: number; ry: number; rz: number;
  sx: number; sy: number; sz: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 260;
const _dummy = new THREE.Object3D();
const _c = new THREE.Color();

export class Effects {
  private mesh: THREE.InstancedMesh;
  private items: Particle[] = [];
  private count = 0;
  private rng = mulberry32(445566);
  private rings: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private lines: THREE.InstancedMesh;
  private lineSeeds: Float32Array;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.12, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
      MAX_PARTICLES,
    );
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.items.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 1, gravity: 12, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, color: new THREE.Color() });
      this.mesh.setColorAt(i, _c.setHex(0xffffff));
    }

    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.055, 8, 48),
        new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffc83d : 0x7ef3ff, transparent: true, opacity: 0, depthWrite: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.visible = false;
      scene.add(ring);
      this.rings.push({ mesh: ring, life: 0 });
    }

    this.lines = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.04, 0.04, 3.2),
      new THREE.MeshBasicMaterial({ color: 0xfff6df, transparent: true, opacity: 0.55, depthWrite: false }),
      42,
    );
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lineSeeds = new Float32Array(42 * 3);
    for (let i = 0; i < 42; i++) {
      this.lineSeeds[i * 3] = (this.rng() - 0.5) * 22;
      this.lineSeeds[i * 3 + 1] = this.rng() * 10 + 0.4;
      this.lineSeeds[i * 3 + 2] = this.rng() * 36;
    }
    scene.add(this.lines);
    this.scene = scene;
  }
  private scene: THREE.Scene;

  burst(x: number, y: number, z: number, count: number, color: number, kind: "spark" | "feather" | "water" | "confetti" = "spark"): void {
    for (let i = 0; i < count; i++) {
      const idx = this.count < MAX_PARTICLES ? this.count++ : Math.floor(this.rng() * MAX_PARTICLES);
      const p = this.items[idx];
      const a = this.rng() * Math.PI * 2;
      const spd = kind === "feather" ? 2 + this.rng() * 5 : kind === "water" ? 3 + this.rng() * 6 : 4 + this.rng() * 9;
      p.x = x + (this.rng() - 0.5) * 0.6;
      p.y = y + this.rng() * 0.5;
      p.z = z + (this.rng() - 0.5) * 0.6;
      p.vx = Math.cos(a) * spd;
      p.vz = Math.sin(a) * spd + (kind === "spark" ? -4 : 2);
      p.vy = kind === "water" ? 5 + this.rng() * 6 : kind === "feather" ? 4 + this.rng() * 5 : 3 + this.rng() * 8;
      p.maxLife = p.life = kind === "feather" ? 1.4 + this.rng() * 0.7 : 0.55 + this.rng() * 0.55;
      p.gravity = kind === "feather" ? 4.5 : kind === "water" ? 22 : 15;
      p.size = kind === "feather" ? 1.5 + this.rng() * 0.8 : kind === "confetti" ? 1.1 : 0.9 + this.rng() * 0.9;
      p.sx = kind === "feather" ? 0.55 : kind === "confetti" ? 1.5 : 1;
      p.sy = kind === "feather" ? 0.16 : kind === "confetti" ? 0.2 : 1;
      p.sz = kind === "feather" ? 1.6 : kind === "confetti" ? 0.7 : 1;
      p.rx = this.rng() * 6; p.ry = this.rng() * 6; p.rz = this.rng() * 6;
      p.color.setHex(kind === "confetti" ? [0xef5d47, 0xffc83d, 0x2ec4b6, 0x7c77f2, 0xffffff][i % 5] : color);
      this.mesh.setColorAt(idx, p.color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  bellWave(x: number, z: number): void {
    const r = this.rings.find((it) => it.life <= 0) ?? this.rings[0];
    r.life = 0.85;
    r.mesh.position.set(x, 0.35, z - 1);
    r.mesh.visible = true;
  }

  update(dt: number, playerX: number, playerZ: number, surging: boolean, time: number): void {
    for (let i = 0; i < this.count; i++) {
      const p = this.items[i];
      p.life -= dt;
      if (p.life <= 0) {
        const lastIndex = --this.count;
        if (i !== lastIndex) {
          this.items[i] = this.items[lastIndex];
          this.items[lastIndex] = p;
          this.mesh.setColorAt(i, this.items[i].color);
          i--;
        }
        continue;
      }
      p.vy -= p.gravity * dt;
      p.vx *= 1 - dt * 1.4;
      p.vz *= 1 - dt * 1.4;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.25; }
      p.rx += dt * 7; p.ry += dt * 5; p.rz += dt * 4;
      const fade = Math.min(1, p.life / (p.maxLife * 0.35));
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.rx, p.ry, p.rz);
      _dummy.scale.set(p.size * p.sx * fade, p.size * p.sy * fade, p.size * p.sz * fade);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
    }
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    for (const r of this.rings) {
      if (r.life > 0) {
        r.life -= dt;
        const t = 1 - Math.max(0, r.life) / 0.85;
        r.mesh.scale.setScalar(0.6 + t * 22);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.75;
        r.mesh.position.y += dt * 1.2;
        if (r.life <= 0) r.mesh.visible = false;
      }
    }

    this.lines.visible = surging;
    if (surging) {
      for (let i = 0; i < 42; i++) {
        const sx = playerX + this.lineSeeds[i * 3];
        const sy = this.lineSeeds[i * 3 + 1];
        const zOff = (this.lineSeeds[i * 3 + 2] - time * 65) % 36;
        const sz = playerZ + 10 - (zOff < 0 ? zOff + 36 : zOff);
        _dummy.position.set(sx, sy, sz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1.2 + Math.abs(sx - playerX) * 0.08);
        _dummy.updateMatrix();
        this.lines.setMatrixAt(i, _dummy.matrix);
      }
      this.lines.instanceMatrix.needsUpdate = true;
    }
  }

  reset(): void {
    this.count = 0;
    this.mesh.count = 0;
    for (const r of this.rings) { r.life = 0; r.mesh.visible = false; }
    this.lines.visible = false;
  }

  dispose(): void {
    this.scene.remove(this.mesh, this.lines);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
  }
}
